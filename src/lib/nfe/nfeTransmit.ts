import type { NfeConfig, NfeEnvironment } from './config';
import { brasiliaIso, buildAccessKey, randomCNF } from './payload';
import { MAX_NFE_RETRIES } from './retry';
import { authorize, consult, type SefazCert } from './sefaz';
import {
  RESEND_AFTER_MS,
  counterRef,
  docsRef,
  nfeDocToken,
  nfeField,
  notify,
  orderRef,
  withoutPendingMarker,
  writeRecord,
} from './serviceBase';
import type { NfeRecord, NfeStatus } from './types';

// Envio à SEFAZ, consulta pela chave e os desvios (falha passageira, número já usado).

/** Grava a nota autorizada (registro + XML) a partir do envio ou da consulta. */
/** Nota já em envio ou resolvida: não emite de novo. */
export const IN_FLIGHT_OR_DONE = new Set<NfeStatus>(['autorizada', 'processando', 'denegada', 'inutilizada']);

/**
 * Registro "processando" da próxima tentativa, dentro da transação. Nota
 * rejeitada volta com o mesmo número e série; senão reserva o próximo do
 * contador do ambiente (homologação começa do 1, produção do número
 * configurado no painel).
 */
export function nextNfeRecord(
  tx: FirebaseFirestore.Transaction,
  counter: FirebaseFirestore.DocumentSnapshot,
  prev: NfeRecord | undefined,
  env: NfeEnvironment,
  config: NfeConfig,
  cMunDest: string,
  by?: string,
): NfeRecord {
  // Número já usado por outra nota (539) não volta: pega o próximo.
  const reuse = prev?.status === 'erro' && !prev.numeroUsado;
  let number = reuse ? prev.numero : undefined;
  let serie = reuse ? prev.serie : undefined;
  if (!number || !serie) {
    const c = (counter.get(env) as { serie?: number; proximo?: number } | undefined) ?? {};
    serie = config.serie;
    const floor = env === 'homologacao' ? 1 : config.proximoNumero;
    number = c.serie === serie ? Math.max(c.proximo ?? 1, floor) : floor;
    tx.set(counterRef(), { [env]: { serie, proximo: number + 1 } }, { merge: true });
  }
  const dhEmi = brasiliaIso(new Date());
  const cNF = randomCNF(number);
  const now = new Date().toISOString();
  return {
    environment: env,
    status: 'processando',
    attempt: (prev?.attempt ?? 0) + 1,
    numero: number,
    serie,
    cNF,
    dhEmi,
    cMunDest,
    chave: buildAccessKey(config.ufEmitente, dhEmi, config.cnpj, serie, number, cNF),
    requestedAt: now,
    updatedAt: now,
    mensagem: null,
    ...(by ? { by } : {}),
  };
}

/**
 * Hora da autorização na SEFAZ (dhRecbto), de onde contam as 24h para
 * cancelar. Sem ela (ou ilegível), a hora em que a resposta chegou aqui.
 */
function authorizationTime(dhRecbto: string | undefined, now = new Date()): string {
  const t = dhRecbto ? Date.parse(dhRecbto) : NaN;
  return Number.isFinite(t) && t <= now.getTime() ? new Date(t).toISOString() : now.toISOString();
}

async function markAuthorized(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  data: { nProt: string; dhRecbto?: string; xml?: string; protNFe?: unknown },
  slot = nfeField(env),
) {
  const now = authorizationTime(data.dhRecbto);
  if (rec.chave) {
    await docsRef(orderId, rec.chave).set(
      {
        ...(data.xml ? { xml: data.xml } : {}),
        ...(data.protNFe ? { protNFe: JSON.stringify(data.protNFe) } : {}),
        authorizedAt: now,
      },
      { merge: true },
    );
  }
  await writeRecord(
    orderId,
    env,
    {
      status: 'autorizada',
      nProt: data.nProt,
      authorizedAt: rec.authorizedAt ?? now,
      mensagem: null,
      docToken: nfeDocToken(orderId, env),
      xmlPendente: data.xml ? undefined : true,
    },
    slot,
  );
}

/** Envia (ou reenvia) a nota já identificada no registro e aplica o resultado. */
export async function transmit(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  cert: SefazCert,
  config: NfeConfig,
  slot = nfeField(env),
): Promise<NfeStatus> {
  const doc = (await docsRef(orderId, rec.chave!).get()).data();
  if (!doc?.nfe) {
    // Nunca saiu daqui (o conteúdo é guardado antes do envio). Lançar erro
    // deixava a nota em "Enviando à SEFAZ" para sempre.
    const message = 'A nota não chegou a ser enviada à SEFAZ. Emita de novo: o número é o mesmo.';
    await writeRecord(orderId, env, { status: 'erro', mensagem: message }, slot);
    return 'erro';
  }
  const nfe = JSON.parse(doc.nfe as string);
  const result = await authorize(env, cert, config.ufEmitente, config.cnpj, nfe, rec.chave!);
  switch (result.kind) {
    case 'autorizada':
      await markAuthorized(
        orderId,
        env,
        rec,
        { nProt: result.nProt, dhRecbto: result.dhRecbto, xml: result.xml },
        slot,
      );
      return 'autorizada';
    case 'duplicada':
      return reconcile(orderId, env, rec, cert, config, false, slot);
    case 'numero_usado':
      return adoptOrRetryUsedNumber(orderId, env, rec, cert, config, result, slot);
    case 'incerta':
      await writeRecord(
        orderId,
        env,
        {
          status: 'processando',
          mensagem: `A SEFAZ não confirmou a nota (${result.motivo}). Conferimos de novo em instantes`,
        },
        slot,
      );
      return 'processando';
    case 'denegada':
      await writeRecord(
        orderId,
        env,
        { status: 'denegada', mensagem: `Uso denegado pela SEFAZ (${result.cStat}): ${result.motivo}` },
        slot,
      );
      await notify(orderId, env, `uso denegado pela SEFAZ (${result.motivo.slice(0, 200)})`);
      return 'denegada';
    case 'rejeitada': {
      const message = `Rejeitada pela SEFAZ${result.cStat === '?' ? '' : ` (${result.cStat})`}: ${result.motivo}`;
      // Só a nota de venda volta sozinha (o cron lê a fila dos pedidos).
      if (result.passageira && slot === nfeField(env)) {
        return transientFailure(orderId, env, rec.retentativas ?? 0, message);
      }
      await writeRecord(orderId, env, { status: 'erro', mensagem: message, passageira: undefined }, slot);
      await notify(orderId, env, message);
      return 'erro';
    }
  }
}

/**
 * Falha passageira da SEFAZ na nota de venda: fica como erro, com o número e
 * a chave, e o pedido volta para a fila do cron, que confere a chave e
 * reenvia o mesmo conteúdo (retryTransientNfe). No teto, para e avisa.
 */
export async function transientFailure(
  orderId: string,
  env: NfeEnvironment,
  attempts: number,
  message: string,
): Promise<NfeStatus> {
  if (attempts < MAX_NFE_RETRIES) {
    await writeRecord(
      orderId,
      env,
      {
        status: 'erro',
        passageira: true,
        retentativas: attempts,
        mensagem: `${message}. O sistema tenta de novo sozinho.`,
      },
      nfeField(env),
      env === 'producao' ? { nfePendente: true } : {},
    );
    return 'erro';
  }
  const final = `${message} (sem sucesso em ${attempts} novas tentativas automáticas; emita de novo pelo painel do pedido)`;
  await writeRecord(
    orderId,
    env,
    { status: 'erro', passageira: undefined, retentativas: attempts, mensagem: final },
    nfeField(env),
    withoutPendingMarker(env),
  );
  await notify(orderId, env, final);
  return 'erro';
}

/**
 * Rejeição 539: a série e o número já têm outra nota na SEFAZ. Se a chave
 * dela é de uma tentativa anterior deste pedido (a resposta se perdeu), a
 * nota é essa: confere e adota. Senão o número é de outra nota (outro
 * sistema, série repetida): a próxima tentativa usa um número novo.
 */
async function adoptOrRetryUsedNumber(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  cert: SefazCert,
  config: NfeConfig,
  result: { chaveExistente?: string; motivo: string },
  slot: string,
): Promise<NfeStatus> {
  const otherKey = result.chaveExistente;
  const doc = otherKey && otherKey !== rec.chave ? (await docsRef(orderId, otherKey).get()).data() : undefined;
  if (otherKey && doc?.nfe && doc.environment === env) {
    let ide: { cNF?: string; dhEmi?: string } = {};
    try {
      ide = JSON.parse(doc.nfe as string)?.NFe?.infNFe?.ide ?? {};
    } catch {
      /* fica com o que dá para tirar da chave */
    }
    const adopted: NfeRecord = {
      ...rec,
      chave: otherKey,
      cNF: ide.cNF ?? otherKey.slice(35, 43),
      dhEmi: ide.dhEmi ?? rec.dhEmi,
      status: 'processando',
    };
    await writeRecord(
      orderId,
      env,
      { chave: adopted.chave, cNF: adopted.cNF, dhEmi: adopted.dhEmi, status: 'processando', mensagem: null },
      slot,
    );
    return reconcile(orderId, env, adopted, cert, config, false, slot);
  }
  const message =
    `O número ${rec.numero} da série ${rec.serie} já é de outra nota na SEFAZ${otherKey ? ` (chave ${otherKey})` : ''}. ` +
    'Emita de novo para usar um número novo e confira a série e o próximo número em Configurações > Nota fiscal.';
  await writeRecord(orderId, env, { status: 'erro', numeroUsado: true, mensagem: message }, slot);
  await notify(orderId, env, message);
  return 'erro';
}

/** Consulta a chave na SEFAZ e alinha o pedido. `resend`: reenviar se não constar. */
export async function reconcile(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  cert: SefazCert,
  config: NfeConfig,
  resend: boolean,
  slot = nfeField(env),
): Promise<NfeStatus> {
  const res = await consult(env, cert, config.ufEmitente, config.cnpj, rec.chave!);
  return applyConsult(orderId, env, rec, res, cert, config, resend, slot);
}

export async function applyConsult(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  res: Awaited<ReturnType<typeof consult>>,
  cert: SefazCert,
  config: NfeConfig,
  resend: boolean,
  slot: string,
): Promise<NfeStatus> {
  switch (res.kind) {
    case 'autorizada':
      await markAuthorized(orderId, env, rec, { nProt: res.nProt, dhRecbto: res.dhRecbto, protNFe: res.protNFe }, slot);
      return 'autorizada';
    case 'cancelada':
      await writeRecord(
        orderId,
        env,
        { status: 'cancelada', cancelledAt: rec.cancelledAt ?? new Date().toISOString(), mensagem: null },
        slot,
      );
      return 'cancelada';
    case 'denegada':
      await writeRecord(orderId, env, { status: 'denegada', mensagem: `Uso denegado: ${res.motivo}` }, slot);
      return 'denegada';
    case 'inexistente':
      if (resend && Date.now() - Date.parse(rec.requestedAt) > RESEND_AFTER_MS) {
        // Pedido cancelado nesse meio tempo: a nota não consta lá, não envia.
        const order = env === 'producao' && slot === nfeField(env) ? await orderRef(orderId).get() : null;
        if (order?.get('status') === 'cancelled') {
          await writeRecord(orderId, env, { status: 'erro', mensagem: 'Pedido cancelado antes de a nota sair.' }, slot);
          return 'erro';
        }
        return transmit(orderId, env, rec, cert, config, slot);
      }
      return 'processando';
    case 'erro':
      await writeRecord(orderId, env, { mensagem: `Consulta à SEFAZ falhou: ${res.motivo}` }, slot);
      return rec.status;
  }
}
