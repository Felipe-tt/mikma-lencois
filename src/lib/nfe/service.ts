import * as Sentry from '@sentry/nextjs';
import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { getSettings } from '@/lib/settings/settings';

import { loadCertificate } from './certificate';
import { nfeConfigFrom, type NfeEnvironment } from './config';
import { settleIfCancelled } from './nfeCancel';
import { IN_FLIGHT_OR_DONE, applyConsult, nextNfeRecord, reconcile, transientFailure, transmit } from './nfeTransmit';
import { buildNfe, NfeDataError, nfeProblems, type NfeOrder } from './payload';
import { MAX_NFE_RETRIES, nfeRetryState } from './retry';
import { consult } from './sefaz';
import {
  NO_CERT,
  NfeError,
  PAID_STATUSES,
  assertCertificateNotExpired,
  counterRef,
  destinationMunicipality,
  docsRef,
  loadContext,
  loadCustomer,
  nfeField,
  notify,
  orderRef,
  writeRecord,
  nfeDevSlot,
  withoutPendingMarker,
} from './serviceBase';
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
    problems.push(
      'o CEP do cliente não foi encontrado ou não é do estado informado (confirme o endereço com o cliente; se estiver errado, cancele e refaça o pedido)',
    );
  }
  if (problems.length > 0 || transient) {
    let message = `Faltam dados: ${problems.join('; ')}`;
    if (shouldRetry) {
      message = 'A consulta do município pelo CEP do cliente falhou agora. O sistema tenta de novo sozinho.';
    } else if (transient) {
      message = `A consulta do município pelo CEP do cliente falhou (sem sucesso em ${attempts} novas tentativas automáticas; emita de novo pelo painel do pedido).`;
    }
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
        ...(queued && env === 'producao' ? { nfePendente: true } : {}),
        ...(queued ? {} : withoutPendingMarker(env)),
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
  return settleIfCancelled(orderId, env, await transmit(orderId, env, rec, cert, config));
}

/** Nota em processamento: consulta a SEFAZ e reenvia se ela nunca chegou lá. */
export async function syncNfe(orderId: string, env: NfeEnvironment): Promise<NfeStatus> {
  const rec = (await orderRef(orderId).get()).get(nfeField(env)) as NfeRecord | undefined;
  if (!rec) throw new NfeError('Este pedido ainda não tem nota.');
  if (rec.status !== 'processando' || !rec.chave) return rec.status;
  const { cert, config } = await loadContext();
  if (!cert) return rec.status;
  const status = await settleIfCancelled(orderId, env, await reconcile(orderId, env, rec, cert, config, true));
  // O servidor caiu entre reservar o número e guardar a nota: nada foi
  // enviado, então monta de novo com o mesmo número.
  if (status === 'erro' && !(await docsRef(orderId, rec.chave).get()).exists) {
    return issueNfe(orderId, env, { by: 'cron' });
  }
  return status;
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
  return settleIfCancelled(orderId, env, await transmit(orderId, env, next, cert, config));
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

// Base, envio e devolução moram em arquivos próprios; os nomes de fora saem daqui.
export { NfeError, checkDocToken, nfeDevSlot, nfeDocToken, nfeField } from './serviceBase';
export { issueReturnNfe } from './returnNfe';
export { cancelNfe, handleNfeOnOrderCancel, voidNfeNumber } from './nfeCancel';
