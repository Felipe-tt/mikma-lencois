import { createHmac, timingSafeEqual } from 'crypto';

import * as Sentry from '@sentry/nextjs';
import { FieldValue } from 'firebase-admin/firestore';

import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { withPii } from '@/lib/platform/piiCrypto';
import { getSettings } from '@/lib/settings/settings';
import { foldText } from '@/lib/shared/text';
import { TIME_ZONE } from '@/lib/utils/format';

import { loadCertificate } from './certificate';
import { nfeConfigFrom, type NfeConfig, type NfeEnvironment } from './config';
import { municipalityFromCep, type CepMunicipality } from './ibge';
import {
  brasiliaIso,
  buildNfe,
  buildReturnNfe,
  soldAmount,
  buildAccessKey,
  ibsCbsFromInvoice,
  NfeDataError,
  nfeProblems,
  randomCNF,
  isSimplesRtc,
  UF_CODE,
  type IbsCbsSN,
  type NfeOrder,
  type NfeOrderItem,
} from './payload';
import { MAX_NFE_RETRIES, nfeRetryState } from './retry';
import { authorize, cancel, consult, voidNumberRange, type SefazCert } from './sefaz';
import type { NfeRecord, NfeStatus } from './types';

/**
 * Ciclo de vida da NF-e de um pedido, emitida direto na SEFAZ com o
 * certificado A1 da loja (sem serviço pago). A nota de produção fica em
 * `order.nfe` e a de teste (homologação) em `order.nfeTeste`.
 *
 * Garantias:
 * - Sem certificado importado, nada é gerado.
 * - Nunca duas notas para o mesmo pedido: número, série, código e data de
 *   emissão ficam gravados antes do envio, e sem resposta da SEFAZ a nota é
 *   CONSULTADA pela chave antes de qualquer reenvio.
 * - Numeração sequencial por transação (secureConfig/nfeNumeracao).
 * - Rejeitada: a nova tentativa reusa o mesmo número. Pedido cancelado com
 *   número usado e sem nota: o número é inutilizado.
 */

export class NfeError extends Error {
  constructor(
    message: string,
    public readonly httpStatus = 400,
  ) {
    super(message);
  }
}

export const nfeField = (env: NfeEnvironment) => (env === 'producao' ? 'nfe' : 'nfeTeste');

const PAID_STATUSES = new Set(['paid', 'preparing', 'shipped', 'delivered']);
// A SEFAZ só deixa cancelar a NF-e até 24h depois da autorização.
const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;
// Sem resposta da SEFAZ por este tempo e a nota não consta lá: reenvia.
const RESEND_AFTER_MS = 2 * 60 * 1000;
const NO_CERT = 'Importe o certificado digital A1 em Configurações > Nota fiscal para emitir notas.';

const orderRef = (orderId: string) => adminDb.collection('orders').doc(orderId);
const docsRef = (orderId: string, accessKey: string) => orderRef(orderId).collection('nfeDocs').doc(accessKey);
const counterRef = () => adminDb.collection('secureConfig').doc('nfeNumeracao');

/**
 * Chave dos links da nota. Sem ela (variável faltando ou curta), nenhum link
 * é gerado nem aceito. Antes a chave caía para texto vazio, e qualquer um
 * assinava o link da DANFE de qualquer pedido (nome, CPF e endereço).
 */
function docSecret(): string | null {
  const secret = process.env.STAFF_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

/** Assinatura do link público da DANFE/XML de um pedido ('' sem a chave). */
export function nfeDocToken(orderId: string, env: NfeEnvironment): string {
  const secret = docSecret();
  if (!secret) return '';
  return createHmac('sha256', secret).update(`nfe-doc:${orderId}:${env}`).digest('base64url').slice(0, 32);
}
export function checkDocToken(orderId: string, env: NfeEnvironment, token: string): boolean {
  const expected = Buffer.from(nfeDocToken(orderId, env));
  const got = Buffer.from(token);
  return expected.length > 0 && expected.length === got.length && timingSafeEqual(expected, got);
}

async function writeRecord(
  orderId: string,
  env: NfeEnvironment,
  patch: Partial<NfeRecord>,
  slot = nfeField(env),
  orderFields: Record<string, unknown> = {},
) {
  const field = slot;
  const update: Record<string, unknown> = { ...orderFields, [`${field}.updatedAt`]: new Date().toISOString() };
  for (const [k, v] of Object.entries(patch)) update[`${field}.${k}`] = v === undefined ? FieldValue.delete() : v;
  // Nota de devolução fica num mapa (nfeDev.<troca>), que não dá para buscar:
  // a marca no pedido deixa o aviso de número parado achar a rejeitada.
  if (env === 'producao' && slot.startsWith('nfeDev.') && patch.status === 'erro') update.nfeDevErro = true;
  await orderRef(orderId).update(update);
}

async function notify(orderId: string, env: NfeEnvironment, message: string) {
  if (env !== 'producao') return;
  Sentry.captureMessage('nfe: atenção', { level: 'warning', extra: { orderId, message } });
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'nfe_error',
      orderId,
      message: `Nota fiscal do pedido #${orderId.slice(-8).toUpperCase()}: ${message.slice(0, 300)}`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});
}

async function loadCustomer(order: FirebaseFirestore.DocumentData) {
  const uid = order.userId as string | undefined;
  const user = withPii(uid ? (await adminDb.collection('users').doc(uid).get()).data() : {});
  let email = (user.email as string | undefined) || (order.customerEmail as string | undefined);
  if (!email && uid) {
    email = await adminAuth.getUser(uid).then(
      u => u.email,
      () => undefined,
    );
  }
  return {
    name: String(user.name ?? user.displayName ?? order.customerName ?? ''),
    cpf: String(user.cpf ?? ''),
    email,
    phone: user.phone as string | undefined,
  };
}

async function loadContext() {
  const cert = await loadCertificate();
  const config = nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>);
  const validTo = cert?.info?.validTo;
  return {
    cert: cert ? ({ pfx: cert.pfx, password: cert.password } as SefazCert) : null,
    config,
    vencido: !!validTo && Date.parse(validTo) < Date.now() ? validTo : null,
  };
}

/**
 * Certificado vencido: a biblioteca nem carrega, e o erro voltava como
 * "Rejeitada pela SEFAZ", com um número de nota gasto em cada pedido.
 * Para antes de reservar número.
 */
function assertCertificateNotExpired(expiredAt: string | null) {
  if (!expiredAt) return;
  const day = new Date(expiredAt).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE });
  throw new NfeError(
    `O certificado digital venceu em ${day}. Importe o novo em Configurações > Nota fiscal para emitir notas.`,
  );
}

const norm = (v: unknown) => foldText(String(v ?? '')).trim();
/** Cliente da mesma cidade da loja: o código IBGE já é conhecido (sem consulta). */
function sameCityCode(addr: { city?: string; state?: string } | undefined, config: NfeConfig): string | null {
  return addr && norm(addr.city) === norm(config.municipio) && norm(addr.state) === norm(config.ufEmitente)
    ? config.codMunicipio
    : null;
}

/** Município do cliente: o da nota já montada, o da loja ou o da consulta do CEP. */
async function destinationMunicipality(
  current: NfeRecord | undefined,
  addr: { cep?: string; city?: string; state?: string } | undefined,
  config: NfeConfig,
): Promise<CepMunicipality> {
  const known = current?.cMunDest ?? sameCityCode(addr, config);
  return known ? { ibge: known } : municipalityFromCep(addr?.cep ?? '', addr?.state ?? '');
}

/** Grava a nota autorizada (registro + XML) a partir do envio ou da consulta. */
/** Nota já em envio ou resolvida: não emite de novo. */
const IN_FLIGHT_OR_DONE = new Set<NfeStatus>(['autorizada', 'processando', 'denegada', 'inutilizada']);

/**
 * Registro "processando" da próxima tentativa, dentro da transação. Nota
 * rejeitada volta com o mesmo número e série; senão reserva o próximo do
 * contador do ambiente (homologação começa do 1, produção do número
 * configurado no painel).
 */
function nextNfeRecord(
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
export function authorizationTime(dhRecbto: string | undefined, now = new Date()): string {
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
async function transmit(
  orderId: string,
  env: NfeEnvironment,
  rec: NfeRecord,
  cert: SefazCert,
  config: NfeConfig,
  slot = nfeField(env),
): Promise<NfeStatus> {
  const doc = (await docsRef(orderId, rec.chave!).get()).data();
  if (!doc?.nfe) throw new Error('nota sem conteúdo salvo');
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
        { status: 'processando', mensagem: `SEFAZ sem resposta (${result.motivo}); conferindo de novo em instantes` },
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
async function transientFailure(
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
async function reconcile(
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

async function applyConsult(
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
        return transmit(orderId, env, rec, cert, config, slot);
      }
      return 'processando';
    case 'erro':
      await writeRecord(orderId, env, { mensagem: `Consulta à SEFAZ falhou: ${res.motivo}` }, slot);
      return rec.status;
  }
}

/**
 * Pedido com nota de produção registrada sai da fila do cron (nfePendente,
 * marcado no pagamento): a partir daí o cron não precisa mais lê-lo.
 */
export const withoutPendingMarker = (env: NfeEnvironment) =>
  env === 'producao' ? { nfePendente: FieldValue.delete() } : {};

/**
 * Emite a nota do pedido (ou continua uma emissão em andamento). Seguro para
 * chamar quantas vezes for.
 */
export async function issueNfe(orderId: string, env: NfeEnvironment, opts: { by?: string } = {}): Promise<NfeStatus> {
  const { cert, config, vencido } = await loadContext();
  if (!cert) throw new NfeError(NO_CERT);
  const field = nfeField(env);
  const isHomologation = env === 'homologacao';

  const snap = await orderRef(orderId).get();
  if (!snap.exists) throw new NfeError('Pedido não encontrado', 404);
  const order = snap.data()!;
  const current = order[field] as NfeRecord | undefined;
  if (env === 'producao' && !PAID_STATUSES.has(order.status as string)) {
    throw new NfeError('A nota de produção só sai para pedido pago e não cancelado.');
  }
  if (current?.status === 'autorizada' || current?.status === 'denegada' || current?.status === 'inutilizada') {
    return current.status;
  }
  if (current?.status === 'processando') return syncNfe(orderId, env);
  assertCertificateNotExpired(vencido);

  // Antes de gastar um número: dados completos e município do cliente.
  const customer = await loadCustomer(order);
  const nfeOrder = { id: orderId, ...order } as NfeOrder;
  const problems = nfeProblems(nfeOrder, customer, config, isHomologation);
  const municipality = problems.length === 0 ? await destinationMunicipality(current, order.address, config) : null;
  const cMunDest = municipality && 'ibge' in municipality ? municipality.ibge : null;
  const failure = municipality && 'falha' in municipality ? municipality.falha : null;
  // Consulta do CEP fora do ar: não é dado faltando. Fica na fila e o cron
  // tenta de novo com espera, como a falha passageira da SEFAZ.
  const transient = failure === 'indisponivel';
  // Só conta como nova tentativa se a anterior já era essa mesma falha.
  const attempts =
    transient && current?.status === 'pendente_dados' && current.passageira ? (current.retentativas ?? 0) + 1 : 0;
  const shouldRetry = transient && attempts < MAX_NFE_RETRIES;
  if (failure === 'invalido') {
    problems.push('o CEP do cliente não foi encontrado ou não é do estado informado (corrija o endereço)');
  }
  if (problems.length > 0 || transient) {
    const message = !transient
      ? `Faltam dados: ${problems.join('; ')}`
      : shouldRetry
        ? 'A consulta do município pelo CEP do cliente falhou agora. O sistema tenta de novo sozinho.'
        : `A consulta do município pelo CEP do cliente falhou (sem sucesso em ${attempts} novas tentativas automáticas; emita de novo pelo painel do pedido).`;
    // Relido na transação: outra emissão (webhook, cron, painel) pode ter
    // reservado número e enviado a nota nesse meio tempo, e gravar por cima
    // apagaria a chave dela (o pedido ficaria com duas notas).
    const status = await adminDb.runTransaction(async (tx): Promise<NfeStatus | 'retentar'> => {
      const prev = (await tx.get(orderRef(orderId))).get(field) as NfeRecord | undefined;
      if (prev && IN_FLIGHT_OR_DONE.has(prev.status)) return prev.status;
      // Só a rejeitada tem número reservado e sem nota. O de uma nota
      // cancelada já foi usado: não volta, nem para inutilizar.
      const st: NfeStatus = prev?.status === 'erro' && prev.numero ? 'erro' : 'pendente_dados';
      const now = new Date().toISOString();
      const { passageira: _p, retentativas: _r, ...resto } = prev ?? {};
      const queued = st === 'pendente_dados' && shouldRetry;
      tx.update(orderRef(orderId), {
        [field]: {
          ...(st === 'pendente_dados' ? resto : (prev ?? {})),
          environment: env,
          status: st,
          attempt: prev?.attempt ?? 0,
          requestedAt: prev?.requestedAt ?? now,
          updatedAt: now,
          mensagem: message,
          ...(st === 'pendente_dados' && transient ? { retentativas: attempts } : {}),
          ...(queued ? { passageira: true } : {}),
        },
        ...(queued ? (env === 'producao' ? { nfePendente: true } : {}) : withoutPendingMarker(env)),
      });
      return queued ? 'retentar' : st;
    });
    if (status === 'processando') return syncNfe(orderId, env);
    if (status === 'retentar') return 'pendente_dados';
    if (status !== 'erro' && status !== 'pendente_dados') return status;
    await notify(orderId, env, message);
    return status;
  }

  // Reserva o número e fixa a identidade da nota na mesma transação.
  const rec = await adminDb.runTransaction(async (tx): Promise<NfeRecord | NfeStatus> => {
    const [fresh, counter] = await Promise.all([tx.get(orderRef(orderId)), tx.get(counterRef())]);
    const o = fresh.data()!;
    if (env === 'producao' && !PAID_STATUSES.has(o.status as string)) {
      throw new NfeError('A nota de produção só sai para pedido pago e não cancelado.');
    }
    const prev = o[field] as NfeRecord | undefined;
    if (prev && IN_FLIGHT_OR_DONE.has(prev.status)) return prev.status;
    const next = nextNfeRecord(tx, counter, prev, env, config, cMunDest!, opts.by);
    tx.update(orderRef(orderId), { [field]: next, ...withoutPendingMarker(env) });
    return next;
  });
  if (typeof rec === 'string') return rec === 'processando' ? syncNfe(orderId, env) : rec;

  // Conteúdo da nota salvo ANTES do envio: o reenvio usa exatamente o mesmo.
  let nfe: unknown;
  try {
    nfe = buildNfe(nfeOrder, customer, config, {
      numero: rec.numero!,
      serie: rec.serie!,
      cNF: rec.cNF!,
      dhEmi: rec.dhEmi!,
      homologacao: isHomologation,
      cMunDest: rec.cMunDest!,
    }).nfe;
  } catch (err) {
    // O número já foi reservado: fica como erro e a próxima tentativa o reusa.
    const message =
      err instanceof NfeDataError
        ? `Faltam dados: ${err.problems.join('; ')}`
        : `Falha ao montar a nota: ${(err as Error).message}`;
    await writeRecord(orderId, env, { status: 'erro', mensagem: message });
    await notify(orderId, env, message);
    return 'erro';
  }
  await docsRef(orderId, rec.chave!).set({ environment: env, nfe: JSON.stringify(nfe), createdAt: rec.requestedAt });
  return transmit(orderId, env, rec, cert, config);
}

/** Nota em processamento: consulta a SEFAZ e reenvia se ela nunca chegou lá. */
export async function syncNfe(orderId: string, env: NfeEnvironment): Promise<NfeStatus> {
  const rec = (await orderRef(orderId).get()).get(nfeField(env)) as NfeRecord | undefined;
  if (!rec) throw new NfeError('Este pedido ainda não tem nota.');
  if (rec.status !== 'processando' || !rec.chave) return rec.status;
  const { cert, config } = await loadContext();
  if (!cert) return rec.status;
  return reconcile(orderId, env, rec, cert, config, true);
}

/**
 * Nova tentativa da nota de venda rejeitada por falha passageira (cron).
 * Nunca duas notas: consulta a chave antes; se não consta, reenvia o mesmo
 * conteúdo salvo, com a mesma chave. Consulta sem resposta conta tentativa.
 */
export async function retryTransientNfe(orderId: string, env: NfeEnvironment, now = Date.now()): Promise<NfeStatus> {
  const field = nfeField(env);
  const rec = (await orderRef(orderId).get()).get(field) as NfeRecord | undefined;
  if (!rec) throw new NfeError('Este pedido ainda não tem nota.');
  if (nfeRetryState(rec, now) !== 'agora') return rec.status;
  // Parada na consulta do município: nenhum número usado, emite de novo.
  if (rec.status === 'pendente_dados') return issueNfe(orderId, env, { by: 'cron' });
  const { cert, config } = await loadContext();
  if (!cert) return rec.status;
  const attempts = rec.retentativas ?? 0;
  const res = await consult(env, cert, config.ufEmitente, config.cnpj, rec.chave!);
  if (res.kind === 'erro') {
    return transientFailure(orderId, env, attempts + 1, `Consulta à SEFAZ falhou: ${res.motivo}`);
  }
  if (res.kind !== 'inexistente') {
    return applyConsult(orderId, env, { ...rec, status: 'processando' }, res, cert, config, false, field);
  }

  // Não consta na SEFAZ: volta a "processando" (a mesma de antes) e reenvia.
  const next = await adminDb.runTransaction(async (tx): Promise<NfeRecord | null> => {
    const o = (await tx.get(orderRef(orderId))).data();
    const prev = o?.[field] as NfeRecord | undefined;
    if (env === 'producao' && !PAID_STATUSES.has(o?.status as string)) return null;
    if (
      !prev ||
      prev.status !== 'erro' ||
      !prev.passageira ||
      prev.chave !== rec.chave ||
      (prev.retentativas ?? 0) !== attempts
    ) {
      return null;
    }
    const iso = new Date(now).toISOString();
    const { passageira: _, ...resto } = prev;
    const nextRecord: NfeRecord = {
      ...resto,
      status: 'processando',
      retentativas: attempts + 1,
      requestedAt: iso,
      updatedAt: iso,
      mensagem: null,
    };
    tx.update(orderRef(orderId), { [field]: nextRecord });
    return nextRecord;
  });
  if (!next) return ((await orderRef(orderId).get()).get(`${field}.status`) as NfeStatus | undefined) ?? rec.status;
  return transmit(orderId, env, next, cert, config);
}

/** Cancela a nota autorizada (até 24h depois da autorização). */
export async function cancelNfe(orderId: string, env: NfeEnvironment, justification: string): Promise<NfeStatus> {
  const text = justification.replace(/\s+/g, ' ').trim();
  if (text.length < 15 || text.length > 255) {
    throw new NfeError('A justificativa precisa ter entre 15 e 255 caracteres.');
  }
  const rec = (await orderRef(orderId).get()).get(nfeField(env)) as NfeRecord | undefined;
  if (!rec || rec.status !== 'autorizada' || !rec.chave || !rec.nProt) {
    throw new NfeError('Não há nota autorizada para cancelar.');
  }
  if (rec.authorizedAt && Date.now() - Date.parse(rec.authorizedAt) > CANCEL_WINDOW_MS) {
    throw new NfeError('Passou o prazo de 24h para cancelar a nota. Emita a nota de devolução no painel do pedido.');
  }
  const { cert, config } = await loadContext();
  if (!cert) throw new NfeError(NO_CERT);
  const res = await cancel(env, cert, config.ufEmitente, config.cnpj, {
    chave: rec.chave,
    nProt: rec.nProt,
    justificativa: text,
    dhEvento: brasiliaIso(new Date()),
    ufCode: UF_CODE[config.ufEmitente],
  });
  if (res.ok) {
    await writeRecord(orderId, env, { status: 'cancelada', cancelledAt: new Date().toISOString(), mensagem: null });
    return 'cancelada';
  }
  // Pode ter sido cancelada e a resposta se perdido: a consulta tira a dúvida.
  const check = await consult(env, cert, config.ufEmitente, config.cnpj, rec.chave);
  if (check.kind === 'cancelada') {
    await writeRecord(orderId, env, { status: 'cancelada', cancelledAt: new Date().toISOString(), mensagem: null });
    return 'cancelada';
  }
  await writeRecord(orderId, env, { mensagem: `Cancelamento recusado: ${res.motivo}` });
  throw new NfeError(`A SEFAZ não cancelou a nota: ${res.motivo}`, 502);
}

/** Inutiliza o número de uma nota rejeitada (o pedido não vai mais ter nota). */
export async function voidNfeNumber(orderId: string, env: NfeEnvironment): Promise<NfeStatus> {
  const rec = (await orderRef(orderId).get()).get(nfeField(env)) as NfeRecord | undefined;
  if (!rec || rec.status !== 'erro' || !rec.numero || !rec.serie) {
    throw new NfeError('Não há número de nota rejeitada para inutilizar.');
  }
  if (rec.numeroUsado) throw new NfeError('Este número já é de outra nota na SEFAZ: não há o que inutilizar.');
  const { cert, config } = await loadContext();
  if (!cert) throw new NfeError(NO_CERT);
  const res = await voidNumberRange(env, cert, config.ufEmitente, config.cnpj, {
    serie: rec.serie,
    numero: rec.numero,
    ano: (rec.dhEmi ?? brasiliaIso(new Date())).slice(2, 4),
    justificativa: 'Numero nao utilizado: venda cancelada antes da emissao da nota',
    ufCode: UF_CODE[config.ufEmitente],
  });
  if (!res.ok) {
    await writeRecord(orderId, env, { mensagem: `Inutilização recusada: ${res.motivo}` });
    throw new NfeError(`A SEFAZ não inutilizou o número: ${res.motivo}`, 502);
  }
  await writeRecord(orderId, env, { status: 'inutilizada', mensagem: null });
  return 'inutilizada';
}

/**
 * Pedido cancelado: cancela a nota de produção autorizada (até 24h), senão
 * avisa que precisa de nota de devolução; número rejeitado é inutilizado.
 * Nunca lança.
 */
export async function handleNfeOnOrderCancel(orderId: string): Promise<void> {
  try {
    const rec = (await orderRef(orderId).get()).get('nfe') as NfeRecord | undefined;
    if (!rec) return;
    if (rec.status === 'erro' && rec.numero && !rec.numeroUsado) {
      await voidNfeNumber(orderId, 'producao').catch(err =>
        notify(orderId, 'producao', `pedido cancelado; inutilize o número ${rec.numero} (${(err as Error).message})`),
      );
      return;
    }
    if (rec.status === 'processando') {
      await notify(
        orderId,
        'producao',
        'pedido cancelado com a nota ainda em processamento. Confira no painel do pedido e cancele a nota se ela sair.',
      );
      return;
    }
    if (rec.status !== 'autorizada') return;
    const withinWindow = !rec.authorizedAt || Date.now() - Date.parse(rec.authorizedAt) <= CANCEL_WINDOW_MS;
    if (withinWindow) {
      try {
        await cancelNfe(orderId, 'producao', 'Venda cancelada antes da entrega da mercadoria');
        return;
      } catch (err) {
        console.warn('[nfe] cancelamento automático falhou (%s):', orderId, err);
      }
    }
    await notify(
      orderId,
      'producao',
      `pedido cancelado com a nota nº ${rec.numero} ainda válida. ${withinWindow ? 'Cancele a nota no painel do pedido.' : 'Passou o prazo de cancelamento: emita a nota de devolução no painel do pedido.'}`,
    );
  } catch (err) {
    console.error('[nfe] handleNfeOnOrderCancel falhou (%s):', orderId, err);
  }
}

// Nota rejeitada sem correção por este tempo: avisa que o número está parado.
const STALE_ERROR_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Notas de produção rejeitadas há dias, com o número reservado e sem
 * correção: o número fica pulado na sequência, e a lei pede que número não
 * usado seja inutilizado até o dia 10 do mês seguinte (Ajuste SINIEF 07/05).
 * Avisa a equipe uma vez por tentativa. Para o cron.
 */
export async function warnStaleNfeErrors(now = Date.now()): Promise<number> {
  const message = (rec: NfeRecord, what: string) =>
    `${what} nº ${rec.numero} (série ${rec.serie}) foi rejeitada e o número está parado. ` +
    'Corrija e emita de novo pelo painel do pedido ou, se o pedido não vai ter essa nota, inutilize o número até o dia 10 do mês seguinte.';
  const stuck = (rec: NfeRecord | undefined): rec is NfeRecord =>
    !!rec?.numero && rec.status === 'erro' && !rec.numeroUsado && !rec.avisoNumero;
  let warned = 0;

  const snap = await adminDb.collection('orders').where('nfe.status', '==', 'erro').limit(100).get();
  for (const doc of snap.docs) {
    const rec = doc.get('nfe') as NfeRecord | undefined;
    if (!stuck(rec) || now - Date.parse(rec.updatedAt) < STALE_ERROR_MS) continue;
    await notify(doc.id, 'producao', message(rec, 'a nota'));
    await writeRecord(doc.id, 'producao', { avisoNumero: true });
    warned++;
  }

  // Notas de devolução (uma por troca, dentro do pedido).
  const devs = await adminDb.collection('orders').where('nfeDevErro', '==', true).limit(100).get();
  for (const doc of devs.docs) {
    let pending = false;
    for (const [returnId, rec] of Object.entries((doc.get('nfeDev') ?? {}) as Record<string, NfeRecord>)) {
      if (!stuck(rec)) continue;
      if (now - Date.parse(rec.updatedAt) < STALE_ERROR_MS) {
        pending = true;
        continue;
      }
      await notify(doc.id, 'producao', message(rec, 'a nota de devolução'));
      await writeRecord(doc.id, 'producao', { avisoNumero: true }, nfeDevSlot('producao', returnId));
      warned++;
    }
    if (!pending) await doc.ref.update({ nfeDevErro: FieldValue.delete() });
  }
  return warned;
}

/** Emissão automática depois do pagamento (se ligada e com certificado). Nunca lança. */
export async function autoIssueNfe(orderId: string): Promise<void> {
  try {
    const config = nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>);
    if (!config.autoEmit) return;
    if (!(await loadCertificate())) return; // sem certificado, não gera
    // Pedido suspeito segurado: a nota sai depois que a equipe liberar (cron).
    if ((await orderRef(orderId).get()).get('risk.hold') === true) return;
    await issueNfe(orderId, config.environment, { by: 'auto' });
  } catch (err) {
    console.error('[nfe] emissão automática falhou (%s):', orderId, err);
    Sentry.captureException(err, { tags: { area: 'nfe' }, extra: { orderId } });
  }
}

/**
 * IBS/CBS dos itens da nota da venda, que a devolução espelha (NT 2026.005).
 * Sem o conteúdo salvo da venda: venda anterior à reforma vai sem o grupo;
 * depois dela, vale a configuração (undefined).
 */
async function saleMirror(
  orderId: string,
  sale: NfeRecord,
  config: NfeConfig,
): Promise<Map<string, IbsCbsSN | null> | undefined> {
  const doc = sale.chave ? (await docsRef(orderId, sale.chave).get()).data() : undefined;
  if (typeof doc?.nfe === 'string') {
    try {
      return ibsCbsFromInvoice(JSON.parse(doc.nfe));
    } catch {
      /* conteúdo ilegível: decide pela data */
    }
  }
  return sale.dhEmi && isSimplesRtc(config, sale.dhEmi) ? undefined : new Map();
}

/** As peças cobrem todas as linhas vendidas (o pedido inteiro voltou). */
const returnsEverything = (sold: NfeOrderItem[], items: NfeOrderItem[]) =>
  sold.every(v => (items.find(i => i.sku === v.sku)?.quantity ?? 0) >= v.quantity);

/** Onde fica a nota de devolução de uma troca/devolução, dentro do pedido. */
const nfeDevSlot = (env: NfeEnvironment, returnId: string) =>
  `${env === 'producao' ? 'nfeDev' : 'nfeDevTeste'}.${returnId}`;

/**
 * Peças desta devolução que passam do que a venda teve, contando as que já
 * saíram em outra nota de devolução do mesmo ambiente (autorizada ou a
 * caminho). A troca registrada pela equipe vai direto ao banco, sem a
 * conferência que o cliente tem: sem isto, a mesma peça (ou peça que nem
 * foi vendida, com preço digitado) virava nota de devolução de novo.
 * Devolve o nome da primeira peça fora da conta, ou null.
 */
async function pieceBeyondSale(
  order: Record<string, unknown>,
  env: NfeEnvironment,
  key: string,
  sold: NfeOrderItem[],
  items: NfeOrderItem[],
): Promise<string | null> {
  const soldCount = new Map<string, number>();
  for (const v of sold) soldCount.set(v.sku, (soldCount.get(v.sku) ?? 0) + v.quantity);
  const invoices = (order[env === 'producao' ? 'nfeDev' : 'nfeDevTeste'] ?? {}) as Record<
    string,
    NfeRecord | undefined
  >;
  const others = Object.entries(invoices)
    .filter(([k, r]) => k !== key && (r?.status === 'autorizada' || r?.status === 'processando'))
    .map(([k]) => k);
  // Nota do pedido inteiro já saiu: nada mais volta.
  if (others.includes('cancelamento')) return items[0]?.productName ?? items[0]?.sku ?? 'peça';
  const returned = new Map<string, number>();
  const docs = await Promise.all(others.map(k => adminDb.collection('returns').doc(k).get()));
  for (const d of docs) {
    for (const i of (d.data()?.items ?? []) as NfeOrderItem[]) {
      returned.set(i.sku, (returned.get(i.sku) ?? 0) + (Number(i.quantity) || 0));
    }
  }
  const requested = new Map<string, number>();
  for (const i of items) {
    if (!Number.isInteger(i.quantity) || i.quantity <= 0) return i.productName ?? i.sku;
    requested.set(i.sku, (requested.get(i.sku) ?? 0) + i.quantity);
  }
  for (const i of items) {
    if ((requested.get(i.sku) ?? 0) + (returned.get(i.sku) ?? 0) > (soldCount.get(i.sku) ?? 0)) {
      return i.productName ?? i.sku;
    }
  }
  return null;
}

/**
 * Nota de devolução (entrada) das peças que o cliente devolveu, referenciando
 * a nota da venda do mesmo ambiente. Uma por troca/devolução, com a mesma
 * numeração e as mesmas garantias da nota de venda.
 */
export async function issueReturnNfe(
  orderId: string,
  key: string,
  env: NfeEnvironment,
  opts: { by?: string } = {},
): Promise<NfeStatus> {
  const { cert, config, vencido } = await loadContext();
  if (!cert) throw new NfeError(NO_CERT);
  const isHomologation = env === 'homologacao';
  const slot = nfeDevSlot(env, key);
  const snap = await orderRef(orderId).get();
  if (!snap.exists) throw new NfeError('Pedido não encontrado', 404);
  const order = snap.data()!;
  const sold = (order.items ?? []) as NfeOrderItem[];

  // key = id da troca/devolução, ou "cancelamento" (pedido cancelado depois
  // do prazo de 24h para cancelar a nota: devolve tudo).
  let items: NfeOrderItem[];
  let amountCents: number;
  if (key === 'cancelamento') {
    if (order.status !== 'cancelled') {
      throw new NfeError('Só pedido cancelado tem nota de devolução do pedido inteiro.');
    }
    items = sold;
    amountCents = order.totalCents as number;
  } else {
    const devSnap = await adminDb.collection('returns').doc(key).get();
    const dev = devSnap.data() as
      | {
          orderId: string;
          status: string;
          items: NfeOrderItem[];
          estorno?: { cents?: number };
          refundCents?: number;
          type: string;
        }
      | undefined;
    if (!dev || dev.orderId !== orderId) throw new NfeError('Troca não encontrada', 404);
    if (dev.status !== 'concluida') {
      throw new NfeError('Conclua a troca ou devolução (peças conferidas) antes da nota de devolução.');
    }
    items = dev.items.map(i => ({ ...i, unitPrice: sold.find(v => v.sku === i.sku)?.unitPrice ?? i.unitPrice }));
    // Troca (ou devolução sem estorno registrado): o valor pelo qual as peças
    // saíram na nota da venda, já com o desconto, não o preço cheio. Voltou
    // tudo: o frete da venda entra na nota (buildReturnNfe), então entra
    // no valor; senão ele virava desconto e a nota ficava com vDesc a mais.
    amountCents =
      dev.type === 'devolucao' && (dev.refundCents ?? dev.estorno?.cents)
        ? (dev.refundCents ?? dev.estorno!.cents!)
        : soldAmount({ id: orderId, ...order } as NfeOrder, items) +
          (returnsEverything(sold, items) ? Math.max(0, (order.shippingCents as number | undefined) ?? 0) : 0);
  }
  const full = returnsEverything(sold, items);

  const sale = order[nfeField(env)] as NfeRecord | undefined;
  if (sale?.status !== 'autorizada' || !sale.chave) {
    throw new NfeError('A venda não tem nota autorizada neste ambiente: não há nota a devolver.');
  }
  const current = snap.get(slot) as NfeRecord | undefined;
  if (current?.status === 'autorizada' || current?.status === 'denegada' || current?.status === 'inutilizada') {
    return current.status;
  }
  if (current?.status === 'processando' && current.chave) {
    return reconcile(orderId, env, current, cert, config, true, slot);
  }
  assertCertificateNotExpired(vencido);
  if (key === 'cancelamento') {
    const invoices = (order[env === 'producao' ? 'nfeDev' : 'nfeDevTeste'] ?? {}) as Record<
      string,
      NfeRecord | undefined
    >;
    if (
      Object.entries(invoices).some(
        ([k, r]) => k !== key && (r?.status === 'autorizada' || r?.status === 'processando'),
      )
    ) {
      throw new NfeError(
        'Este pedido já tem nota de devolução de parte das peças: a do pedido inteiro devolveria essas peças de novo.',
        409,
      );
    }
  } else {
    const beyond = await pieceBeyondSale(order, env, key, sold, items);
    if (beyond) {
      throw new NfeError(
        `"${beyond}" passa do que foi vendido neste pedido (ou já saiu em outra nota de devolução). Confira as peças da troca.`,
        409,
      );
    }
  }

  const customer = await loadCustomer(order);
  const nfeOrder = { id: orderId, ...order } as NfeOrder;
  const municipality = await destinationMunicipality(current, order.address, config);
  if ('falha' in municipality) {
    throw new NfeError(
      municipality.falha === 'invalido'
        ? 'O CEP do cliente não foi encontrado ou não é do estado informado. Corrija o endereço do pedido.'
        : 'Não foi possível consultar o município do CEP do cliente agora. Tente de novo em instantes.',
    );
  }
  const cMunDest = municipality.ibge;
  const mirror = await saleMirror(orderId, sale, config);

  const rec = await adminDb.runTransaction(async (tx): Promise<NfeRecord | NfeStatus> => {
    const [fresh, counter] = await Promise.all([tx.get(orderRef(orderId)), tx.get(counterRef())]);
    const prev = fresh.get(slot) as NfeRecord | undefined;
    if (prev && IN_FLIGHT_OR_DONE.has(prev.status)) return prev.status;
    const next = nextNfeRecord(tx, counter, prev, env, config, cMunDest, opts.by);
    tx.update(orderRef(orderId), { [slot]: next });
    return next;
  });
  if (typeof rec === 'string') return rec;

  let nfe: unknown;
  try {
    nfe = buildReturnNfe(
      nfeOrder,
      { items, valorCents: amountCents, inteira: full, refChave: sale.chave, returnId: key, espelho: mirror },
      customer,
      config,
      {
        numero: rec.numero!,
        serie: rec.serie!,
        cNF: rec.cNF!,
        dhEmi: rec.dhEmi!,
        homologacao: isHomologation,
        cMunDest: rec.cMunDest!,
      },
    ).nfe;
  } catch (err) {
    await writeRecord(orderId, env, { status: 'erro', mensagem: `Faltam dados: ${(err as Error).message}` }, slot);
    throw new NfeError(`Faltam dados para a nota de devolução: ${(err as Error).message}`);
  }
  await docsRef(orderId, rec.chave!).set({
    environment: env,
    nfe: JSON.stringify(nfe),
    createdAt: rec.requestedAt,
    devolucao: key,
  });
  return transmit(orderId, env, rec, cert, config, slot);
}
