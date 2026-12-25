/**
 * Migração única dos pedidos antigos: tira do pedido (que o cliente lê
 * direto do banco) os custos e notas da equipe e leva para
 * orders/{id}/interno/custos. Puro, sem banco: usado por
 * scripts/pedidos-custos-internos.mjs e testado em
 * scripts/lib/pedidos-custos-internos.test.ts.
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
export const APAGAR = Symbol('apagar');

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
export function eventoParaPedido(e) {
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
const temValor = v => v !== undefined && v !== null;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** Texto estável de um valor do Firestore (Timestamp pelo instante). */
function chave(v) {
  if (v && typeof v === 'object' && typeof v.toMillis === 'function') return `ts:${v.toMillis()}`;
  if (Array.isArray(v)) return `[${v.map(chave).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .sort()
      .map(k => `${JSON.stringify(k)}:${chave(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}
const semRepetir = lista => {
  const vistos = new Set();
  return lista.filter(i => {
    const k = chave(i);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
};

/** Evento com o formato que eventoParaPedido entende. */
const eventoValido = e =>
  isObj(e) && typeof e.status === 'string' && (e.note === undefined || e.note === null || typeof e.note === 'string');

/** Mesmo evento (como mesmo() de timelineInterna.ts, sem aceitar campo a mais). */
const mesmoEvento = (a, b) =>
  Object.keys(b).every(k => k === 'status' || k === 'at' || k === 'note') &&
  a.status === b.status &&
  chave(a.at) === chave(b.at) &&
  (a.note ?? '') === (b.note ?? '');

/** Versão do evento que fica no pedido (aplicada até parar de mudar). */
function versaoPublica(e) {
  let pub = eventoParaPedido(e);
  for (let i = 0; pub && i < 3; i++) {
    const de_novo = eventoParaPedido(pub);
    if (de_novo && mesmoEvento(de_novo, pub)) break;
    pub = de_novo;
  }
  return pub;
}

const SCALARES_NUM = ['realPriceCents', 'shippingCostCents', 'uberFinalFeeCents'];
const LISTAS = ['uberCanceledRides', 'uberRefundRequests', 'uberRefunds'];
const TAXAS_VOLTA = ['fromShippingCostCents', 'fromFeeCents', 'feeCents'];

/**
 * O que mudar num pedido antigo.
 * @param {Record<string, any>} pedido dados de orders/{id}
 * @param {Record<string, any> | null | undefined} custosAtual dados de orders/{id}/interno/custos
 * @returns {{
 *   pedido: Record<string, unknown>,  // caminho com ponto: valor novo ou APAGAR
 *   custos: Record<string, unknown>,  // campos de primeiro nível, valor inteiro (gravar com mergeFields)
 *   campos: string[],                 // nomes dos campos mexidos (para a contagem)
 *   avisos: string[],                 // o que ficou como estava, e por quê
 * }}
 */
export function migrarPedido(pedido, custosAtual) {
  const c = isObj(custosAtual) ? custosAtual : {};
  const upd = {};
  const custos = {};
  const campos = new Set();
  const avisos = [];
  const apagar = (path, nome = path) => {
    upd[path] = APAGAR;
    campos.add(nome);
  };

  const d = isObj(pedido?.delivery) ? pedido.delivery : null;
  if (d) {
    for (const k of SCALARES_NUM) {
      if (!temValor(d[k])) continue;
      if (num(c[k]) === undefined) custos[k] = d[k];
      apagar(`delivery.${k}`);
    }
    if (temValor(d.uberFeeCheckedFor)) {
      if (typeof c.uberFeeCheckedFor !== 'string') custos.uberFeeCheckedFor = d.uberFeeCheckedFor;
      apagar('delivery.uberFeeCheckedFor');
    }
    for (const k of LISTAS) {
      if (!Array.isArray(d[k])) continue;
      const atual = Array.isArray(c[k]) ? c[k] : [];
      const junto = semRepetir([...d[k], ...atual]);
      if (!Array.isArray(c[k]) || junto.length !== atual.length) custos[k] = junto;
      apagar(`delivery.${k}`);
    }
    const ret = d.uberReturn;
    if (isObj(ret) && TAXAS_VOLTA.some(k => temValor(ret[k]))) {
      if (typeof ret.id === 'string' && ret.id) {
        const todas = isObj(c.uberReturnFees) ? c.uberReturnFees : {};
        const atual = isObj(todas[ret.id]) ? todas[ret.id] : {};
        const nova = { ...atual };
        for (const k of TAXAS_VOLTA) if (temValor(ret[k]) && num(atual[k]) === undefined) nova[k] = ret[k];
        if (chave(nova) !== chave(atual)) custos.uberReturnFees = { ...todas, [ret.id]: nova };
        for (const k of TAXAS_VOLTA) if (temValor(ret[k])) apagar(`delivery.uberReturn.${k}`);
      } else {
        avisos.push('uberReturn sem id: taxas da volta ficaram no pedido');
      }
    }
    // Ligação para o entregador: o número do pedido é da corrida atual (a
    // corrida cancelada zera o campo). Documento de custos da mesma corrida
    // vale mais.
    if (temValor(d.courierCallPhone) || temValor(d.courierCallPin)) {
      const corrida = typeof d.uberDirectDeliveryId === 'string' ? d.uberDirectDeliveryId : '';
      if (corrida && c.courierCall?.deliveryId !== corrida) {
        custos.courierCall = {
          deliveryId: corrida,
          ...(typeof d.courierCallPhone === 'string' && d.courierCallPhone ? { phone: d.courierCallPhone } : {}),
          ...(typeof d.courierCallPin === 'string' && d.courierCallPin ? { pin: d.courierCallPin } : {}),
        };
      }
      if (temValor(d.courierCallPhone)) apagar('delivery.courierCallPhone');
      if (temValor(d.courierCallPin)) apagar('delivery.courierCallPin');
    }
    if (d.uberQuoteId !== undefined) apagar('delivery.uberQuoteId');
  }
  if (isObj(pedido?.selectedShipping) && pedido.selectedShipping.quoteId !== undefined) {
    apagar('selectedShipping.quoteId');
  }

  const p = isObj(pedido?.payment) ? pedido.payment : null;
  if (p && (temValor(p.confirmedManuallyBy) || temValor(p.confirmedManuallyNote))) {
    for (const k of ['confirmedManuallyBy', 'confirmedManuallyNote']) {
      if (!temValor(p[k])) continue;
      if (!c[k]) custos[k] = p[k];
      apagar(`payment.${k}`);
    }
    if (p.confirmedManually !== true) {
      upd['payment.confirmedManually'] = true;
      campos.add('payment.confirmedManually');
    }
  }

  if (Array.isArray(pedido?.timeline)) {
    const noPedido = [];
    const interno = [];
    let irregular = 0;
    for (const e of pedido.timeline) {
      if (!eventoValido(e)) {
        noPedido.push(e);
        irregular++;
        continue;
      }
      const pub = versaoPublica(e);
      const igual = !!pub && mesmoEvento(pub, e);
      if (pub) noPedido.push(igual ? e : pub);
      if (!igual) interno.push(e);
    }
    if (irregular) avisos.push(`timeline: ${irregular} evento(s) fora do formato ficaram no pedido`);
    if (interno.length) {
      upd.timeline = noPedido;
      campos.add('timeline');
      const atual = Array.isArray(c.timeline) ? c.timeline : [];
      custos.timeline = semRepetir([...atual, ...interno]);
    }
  }

  return { pedido: upd, custos, campos: [...campos], avisos };
}

/** true quando não há nada a mudar. */
export const semMudanca = m => !Object.keys(m.pedido).length && !Object.keys(m.custos).length;
