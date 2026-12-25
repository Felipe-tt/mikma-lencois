/**
 * Migração única dos pedidos antigos: tira do pedido (que o cliente lê
 * direto do banco) os custos e notas da equipe e leva para
 * orders/{id}/interno/custos. Puro, sem banco: usado por
 * scripts/pedidos-custos-internos.mjs e testado em
 * scripts/lib/order-internal-costs.test.ts.
 *
 * Mesma precedência de comCustosInternos (src/lib/orders/custosInternos.ts):
 * valor que já está no documento de custos vale mais; listas somam as duas
 * partes (pedido antes, custos depois) sem repetir item igual. A timeline do
 * pedido fica com o que eventoParaPedido deixaria (o cliente vê o mesmo
 * histórico) e o evento completo vai para custos.timeline.
 *
 * eventoParaPedido abaixo é cópia de src/lib/orders/customerTimeline.ts (o
 * script roda em Node puro, sem TypeScript); o teste confere que as duas
 * dão o mesmo resultado.
 */

/** Marca de campo a apagar do pedido (o script troca por FieldValue.delete()). */
export const DELETE = Symbol('apagar');

// ---- cópia de customerTimeline.ts (eventoParaPedido) ----
const UBER_TITLE = {
  'Procurando entregador (Uber Direct)': 'Procurando entregador',
  'Entregador a caminho da loja': 'Entregador a caminho da loja',
  'Entregador saiu com o pacote': 'Entregador retirou o pedido',
  'Entregador a caminho do cliente': 'Entregador a caminho',
  'Entregue via Uber Direct': 'Pedido entregue',
  'Entrega Uber Direct cancelada': null,
  'Pacote devolvido pelo Uber Direct': null,
};
const NOTE_TEXT = [
  'Pedido criado',
  'PIX gerado',
  'Novo PIX gerado pelo cliente',
  'Cliente retirou na loja',
  'Confirmado pelo cliente',
  'Cancelado pelo cliente',
  'Cancelado pelo lojista',
  'Cancelado a pedido do cliente',
  'Conta excluída pelo cliente',
  'Cancelado automaticamente por falta de pagamento após 48h',
];
const INTERNAL_EVENT = [
  /^Pagamento recebido depois d/,
  /^Contestação/,
  /^Código de rastreio corrigido/,
  /^Pedido conferido pela equipe/,
  /^Segunda cobrança paga/,
  /^Pagamento pela AbacatePay .*chegou depois/,
  /^Não foi possível cancelar a etiqueta/,
  /^Não foi possível cancelar a corrida/,
  /^O pacote já estava com a transportadora/,
  /^Pacote de volta na loja/,
];
const REFUND = /^Estorno/;
const CARD_NOTE = /^(Cartão no site|Checkout cartão iniciado) \((\d+)x\)$/;
const cancelReasonIsPublic = note => !REFUND.test(note) && !INTERNAL_EVENT.some(r => r.test(note));

/** @param {{status: string, at: string, note?: string | null}} e */
export function publicEvent(e) {
  const base = { status: e.status, at: e.at };
  const note = (e.note ?? '').trim();
  if (!note) return base;
  if (INTERNAL_EVENT.some(r => r.test(note))) return null;
  if (REFUND.test(note)) return { ...base, note: 'Estorno' };
  if (Object.hasOwn(UBER_TITLE, note)) return UBER_TITLE[note] ? { ...base, note } : null;
  if (NOTE_TEXT.includes(note) || CARD_NOTE.test(note)) return { ...base, note };
  if (e.status === 'cancelled' && cancelReasonIsPublic(note)) return { ...base, note: note.slice(0, 300) };
  return base;
}
// ---- fim da cópia ----

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const hasValue = v => v !== undefined && v !== null;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** Texto estável de um valor do Firestore (Timestamp pelo instante). */
function timeKey(v) {
  if (v && typeof v === 'object' && typeof v.toMillis === 'function') return `ts:${v.toMillis()}`;
  if (Array.isArray(v)) return `[${v.map(timeKey).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .sort()
      .map(k => `${JSON.stringify(k)}:${timeKey(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}
const dedupe = list => {
  const seen = new Set();
  return list.filter(i => {
    const k = timeKey(i);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Evento com o formato que eventoParaPedido entende. */
const isValidEvent = e =>
  isObj(e) && typeof e.status === 'string' && (e.note === undefined || e.note === null || typeof e.note === 'string');

/** Mesmo evento (como mesmo() de timelineInterna.ts, sem aceitar campo a mais). */
const sameEvent = (a, b) =>
  Object.keys(b).every(k => k === 'status' || k === 'at' || k === 'note') &&
  a.status === b.status &&
  timeKey(a.at) === timeKey(b.at) &&
  (a.note ?? '') === (b.note ?? '');

/** Versão do evento que fica no pedido (aplicada até parar de mudar). */
function stablePublicEvent(e) {
  let pub = publicEvent(e);
  for (let i = 0; pub && i < 3; i++) {
    const again = publicEvent(pub);
    if (again && sameEvent(again, pub)) break;
    pub = again;
  }
  return pub;
}

const NUMERIC_SCALARS = ['realPriceCents', 'shippingCostCents', 'uberFinalFeeCents'];
const LISTS = ['uberCanceledRides', 'uberRefundRequests', 'uberRefunds'];
const RETURN_FEES = ['fromShippingCostCents', 'fromFeeCents', 'feeCents'];

/**
 * O que mudar num pedido antigo.
 * @param {Record<string, any>} order dados de orders/{id}
 * @param {Record<string, any> | null | undefined} currentCosts dados de orders/{id}/interno/custos
 * @returns {{
 *   pedido: Record<string, unknown>,  // caminho com ponto: valor novo ou DELETE
 *   custos: Record<string, unknown>,  // campos de primeiro nível, valor inteiro (gravar com mergeFields)
 *   campos: string[],                 // nomes dos campos mexidos (para a contagem)
 *   avisos: string[],                 // o que ficou como estava, e por quê
 * }}
 */
export function migrateOrder(order, currentCosts) {
  const c = isObj(currentCosts) ? currentCosts : {};
  const upd = {};
  const costs = {};
  const fields = new Set();
  const warnings = [];
  const remove = (path, label = path) => {
    upd[path] = DELETE;
    fields.add(label);
  };

  const d = isObj(order?.delivery) ? order.delivery : null;
  if (d) {
    for (const k of NUMERIC_SCALARS) {
      if (!hasValue(d[k])) continue;
      if (num(c[k]) === undefined) costs[k] = d[k];
      remove(`delivery.${k}`);
    }
    if (hasValue(d.uberFeeCheckedFor)) {
      if (typeof c.uberFeeCheckedFor !== 'string') costs.uberFeeCheckedFor = d.uberFeeCheckedFor;
      remove('delivery.uberFeeCheckedFor');
    }
    for (const k of LISTS) {
      if (!Array.isArray(d[k])) continue;
      const current = Array.isArray(c[k]) ? c[k] : [];
      const merged = dedupe([...d[k], ...current]);
      if (!Array.isArray(c[k]) || merged.length !== current.length) costs[k] = merged;
      remove(`delivery.${k}`);
    }
    const ret = d.uberReturn;
    if (isObj(ret) && RETURN_FEES.some(k => hasValue(ret[k]))) {
      if (typeof ret.id === 'string' && ret.id) {
        const allFees = isObj(c.uberReturnFees) ? c.uberReturnFees : {};
        const current = isObj(allFees[ret.id]) ? allFees[ret.id] : {};
        const updated = { ...current };
        for (const k of RETURN_FEES) if (hasValue(ret[k]) && num(current[k]) === undefined) updated[k] = ret[k];
        if (timeKey(updated) !== timeKey(current)) costs.uberReturnFees = { ...allFees, [ret.id]: updated };
        for (const k of RETURN_FEES) if (hasValue(ret[k])) remove(`delivery.uberReturn.${k}`);
      } else {
        warnings.push('uberReturn sem id: taxas da volta ficaram no pedido');
      }
    }
    // Ligação para o entregador: o número do pedido é da corrida atual (a
    // corrida cancelada zera o campo). Documento de custos da mesma corrida
    // vale mais.
    if (hasValue(d.courierCallPhone) || hasValue(d.courierCallPin)) {
      const ride = typeof d.uberDirectDeliveryId === 'string' ? d.uberDirectDeliveryId : '';
      if (ride && c.courierCall?.deliveryId !== ride) {
        costs.courierCall = {
          deliveryId: ride,
          ...(typeof d.courierCallPhone === 'string' && d.courierCallPhone ? { phone: d.courierCallPhone } : {}),
          ...(typeof d.courierCallPin === 'string' && d.courierCallPin ? { pin: d.courierCallPin } : {}),
        };
      }
      if (hasValue(d.courierCallPhone)) remove('delivery.courierCallPhone');
      if (hasValue(d.courierCallPin)) remove('delivery.courierCallPin');
    }
    if (d.uberQuoteId !== undefined) remove('delivery.uberQuoteId');
  }
  if (isObj(order?.selectedShipping) && order.selectedShipping.quoteId !== undefined) {
    remove('selectedShipping.quoteId');
  }

  const p = isObj(order?.payment) ? order.payment : null;
  if (p && (hasValue(p.confirmedManuallyBy) || hasValue(p.confirmedManuallyNote))) {
    for (const k of ['confirmedManuallyBy', 'confirmedManuallyNote']) {
      if (!hasValue(p[k])) continue;
      if (!c[k]) costs[k] = p[k];
      remove(`payment.${k}`);
    }
    if (p.confirmedManually !== true) {
      upd['payment.confirmedManually'] = true;
      fields.add('payment.confirmedManually');
    }
  }

  if (Array.isArray(order?.timeline)) {
    const onOrder = [];
    const internal = [];
    let irregular = 0;
    for (const e of order.timeline) {
      if (!isValidEvent(e)) {
        onOrder.push(e);
        irregular++;
        continue;
      }
      const pub = stablePublicEvent(e);
      const same = !!pub && sameEvent(pub, e);
      if (pub) onOrder.push(same ? e : pub);
      if (!same) internal.push(e);
    }
    if (irregular) warnings.push(`timeline: ${irregular} evento(s) fora do formato ficaram no pedido`);
    if (internal.length) {
      upd.timeline = onOrder;
      fields.add('timeline');
      const current = Array.isArray(c.timeline) ? c.timeline : [];
      costs.timeline = dedupe([...current, ...internal]);
    }
  }

  return { pedido: upd, custos: costs, campos: [...fields], avisos: warnings };
}

/** true quando não há nada a mudar. */
export const isUnchanged = m => !Object.keys(m.pedido).length && !Object.keys(m.custos).length;
