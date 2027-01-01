import type { NfeEnvironment } from './config';
import { brasiliaIso, UF_CODE } from './payload';
import { cancel, consult, voidNumberRange } from './sefaz';
import {
  CANCEL_WINDOW_MS,
  NO_CERT,
  NfeError,
  loadContext,
  nfeField,
  notify,
  orderRef,
  writeRecord,
} from './serviceBase';
import type { NfeRecord, NfeStatus } from './types';

// Cancelar a nota, inutilizar o número e o que fazer com ela quando o pedido é cancelado.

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
  if (check.kind === 'erro') {
    const unsure =
      'A SEFAZ não respondeu. A nota pode ter sido cancelada: toque em cancelar de novo em alguns minutos para conferir.';
    await writeRecord(orderId, env, { mensagem: unsure });
    throw new NfeError(unsure, 502);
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
        'pedido cancelado com a nota ainda em processamento. Se ela sair, o sistema cancela sozinho; confira depois no painel do pedido.',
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

/**
 * Pedido cancelado enquanto a nota estava a caminho da SEFAZ: o cancelamento
 * só encontrou "em processamento". Com a resposta em mãos, cancela a nota
 * que saiu ou inutiliza o número da que não saiu.
 */
export async function settleIfCancelled(orderId: string, env: NfeEnvironment, status: NfeStatus): Promise<NfeStatus> {
  if (env !== 'producao' || (status !== 'autorizada' && status !== 'erro')) return status;
  if ((await orderRef(orderId).get()).get('status') !== 'cancelled') return status;
  await handleNfeOnOrderCancel(orderId);
  const after = (await orderRef(orderId).get()).get(nfeField(env)) as NfeRecord | undefined;
  return after?.status ?? status;
}
