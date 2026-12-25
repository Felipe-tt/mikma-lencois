import { adminDb } from '@/lib/firebase/admin';

import type { NfeConfig, NfeEnvironment } from './config';
import { IN_FLIGHT_OR_DONE, nextNfeRecord, reconcile, transmit } from './nfeTransmit';
import { ibsCbsFromInvoice, isSimplesRtc, type IbsCbsSN, type NfeOrder, type NfeOrderItem } from './payload';
import { buildReturnNfe, soldAmount } from './returnPayload';
import {
  NO_CERT,
  NfeError,
  assertCertificateNotExpired,
  counterRef,
  destinationMunicipality,
  docsRef,
  loadContext,
  loadCustomer,
  nfeField,
  orderRef,
  writeRecord,
  nfeDevSlot,
} from './serviceBase';
import type { NfeRecord, NfeStatus } from './types';

// Nota de devolução (entrada) da troca, espelhando a nota da venda.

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
