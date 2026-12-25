import { describe, it, expect } from 'vitest';

import { customerCancelReason, customerTimeline, eventoParaPedido } from '@/lib/orders/customerTimeline';
import { comCustosInternos, pagoPorFora } from '@/lib/orders/custosInternos';
import { juntarTimeline, type EventoTimeline } from '@/lib/orders/timelineInterna';
import type { CustosInternos } from '@/lib/orders/types';

import { APAGAR, eventoParaPedido as copia, migrarPedido, semMudanca } from './pedidos-custos-internos.mjs';

type Doc = Record<string, unknown>;
const clone = <T>(v: T): T => structuredClone(v);

/** Aplica a mudança como o Firestore faria (update com caminho e set com mergeFields). */
function aplicar(pedido: Doc, custos: Doc | null) {
  const m = migrarPedido(pedido, custos);
  const p = clone(pedido);
  for (const [path, v] of Object.entries(m.pedido)) {
    const partes = path.split('.');
    let o = p as Record<string, unknown>;
    for (const k of partes.slice(0, -1)) o = (o[k] ??= {}) as Record<string, unknown>;
    const ult = partes[partes.length - 1];
    if (v === APAGAR) delete o[ult];
    else o[ult] = v;
  }
  const c = Object.keys(m.custos).length ? { ...(custos ?? {}), ...clone(m.custos) } : custos;
  return { pedido: p, custos: c, m };
}

const tl = (status: string, note?: string, at = '2026-05-01T10:00:00.000Z'): EventoTimeline => ({
  status,
  at,
  ...(note !== undefined ? { note } : {}),
});

const TIMELINE = [
  tl('created', 'Pedido criado', '2026-05-01T10:00:00.000Z'),
  tl('pending_payment', 'PIX gerado', '2026-05-01T10:00:01.000Z'),
  tl('paid', 'Marcado como pago manualmente por equipe@loja: pagou no balcão', '2026-05-01T11:00:00.000Z'),
  tl('paid', 'Segunda cobrança paga (tx_abc). Estorne a cobrança em dobro', '2026-05-01T11:05:00.000Z'),
  tl('preparing', undefined, '2026-05-01T12:00:00.000Z'),
  tl('shipped', 'Procurando entregador (Uber Direct)', '2026-05-01T13:00:00.000Z'),
  tl('shipped', 'Uber Direct: custo final R$ 18,40', '2026-05-01T13:01:00.000Z'),
  tl('shipped', 'Entrega Uber Direct cancelada', '2026-05-01T13:30:00.000Z'),
  tl('shipped', 'Entregador a caminho do cliente', '2026-05-01T14:00:00.000Z'),
  tl('delivered', 'Entregue via Uber Direct', '2026-05-01T15:00:00.000Z'),
  tl('refunded', 'Estorno de R$ 10,00 por equipe@loja (tx_123)', '2026-05-02T10:00:00.000Z'),
  tl('shipped', 'Código de rastreio corrigido por equipe@loja', '2026-05-02T11:00:00.000Z'),
];

const PEDIDO_ANTIGO: Doc = {
  status: 'delivered',
  updatedAt: { seconds: 1, nanoseconds: 0 },
  clientIp: '203.0.113.9',
  addressKey: 'k1',
  cpfHash: 'h1',
  totalCents: 25000,
  payment: {
    method: 'pix',
    txId: 'tx_1',
    paidAt: '2026-05-01T11:00:00.000Z',
    confirmedManuallyBy: 'uid_staff',
    confirmedManuallyNote: 'pagou no balcão',
  },
  selectedShipping: { carrier: 'uber_direct', label: 'Motoboy', priceCents: 0, estimatedDays: 0, quoteId: 'dqt_1' },
  delivery: {
    carrier: 'uber_direct',
    label: 'Motoboy',
    priceCents: 0,
    estimatedDays: 0,
    uberSandbox: false,
    realPriceCents: 1800,
    shippingCostCents: 1750,
    uberFinalFeeCents: 1840,
    uberFeeCheckedFor: 'del_2',
    uberQuoteId: 'dqt_1',
    uberDirectDeliveryId: 'del_2',
    uberCanceledRides: [{ id: 'del_1', feeCents: 900, at: '2026-05-01T13:30:00.000Z' }],
    uberRefundRequests: [{ deliveryId: 'del_1', at: '2026-05-01T14:00:00.000Z' }],
    uberRefunds: [{ deliveryId: 'del_1', cents: 900 }],
    uberReturn: {
      id: 'ret_1',
      fromDeliveryId: 'del_2',
      status: 'delivered',
      startedAt: '2026-05-02T09:00:00.000Z',
      feeCents: 900,
      fromFeeCents: 1600,
      fromShippingCostCents: 1500,
    },
    courierPhone: '+5511999990000',
    courierCallPhone: '+5511988887777',
    courierCallPin: '1234',
    proof: { photoPath: 'orders/x/proof.jpg' },
  },
  timeline: TIMELINE,
};

// Pedido do meio da transição: custos já tem parte dos dados, mais novos.
const CUSTOS_PARCIAL: CustosInternos = {
  uberFinalFeeCents: 1900,
  uberReturnFees: { ret_1: { feeCents: 950 }, ret_0: { feeCents: 100 } },
  uberRefunds: [{ deliveryId: 'del_2', cents: 1900 } as never],
  confirmedManuallyBy: 'uid_outro',
  timeline: [tl('cancelled', 'Pedido conferido pela equipe', '2026-05-03T00:00:00.000Z')],
  courierCall: { deliveryId: 'del_velha', phone: '+5511900000000' },
};

const CASOS: Array<[string, Doc, Doc | null]> = [
  ['pedido antigo completo, sem custos', PEDIDO_ANTIGO, null],
  ['pedido antigo com custos parciais', PEDIDO_ANTIGO, CUSTOS_PARCIAL as Doc],
  [
    'cancelado com motivo para o cliente e só notas',
    {
      status: 'cancelled',
      updatedAt: 5,
      payment: { method: 'card', confirmedManuallyBy: 'uid_staff', confirmedManuallyNote: '' },
      delivery: { carrier: 'correios', priceCents: 2500, realPriceCents: 2500, shippingCostCents: 2300 },
      timeline: [
        tl('created', 'Pedido criado'),
        tl('cancelled', '  Produto esgotado, desculpe  ', '2026-05-01T10:10:00.000Z'),
        tl('cancelled', 'Estorno feito na AbacatePay por equipe@loja', '2026-05-01T10:11:00.000Z'),
        tl(
          'payment_confirmed',
          'Pagamento recebido depois do cancelamento (tx). Estorne o cliente.',
          '2026-05-01T10:12:00.000Z',
        ),
        tl('paid', 'Cartão no site (3x)', '2026-05-01T10:13:00.000Z'),
      ],
    },
    null,
  ],
];

const MOVIDOS = [
  'realPriceCents',
  'shippingCostCents',
  'uberFinalFeeCents',
  'uberFeeCheckedFor',
  'uberCanceledRides',
  'uberRefundRequests',
  'uberRefunds',
  'courierCallPhone',
  'courierCallPin',
  'uberQuoteId',
];

/** Pedido sem os campos que a migração tira (o resto tem de ficar igual). */
function semMovidos(p: Doc) {
  const o = clone(p) as Record<string, Record<string, unknown>>;
  delete o.timeline;
  for (const k of MOVIDOS) delete o.delivery?.[k];
  const ret = o.delivery?.uberReturn as Record<string, unknown> | undefined;
  if (ret) for (const k of ['feeCents', 'fromFeeCents', 'fromShippingCostCents']) delete ret[k];
  delete o.selectedShipping?.quoteId;
  if (o.payment) {
    delete o.payment.confirmedManuallyBy;
    delete o.payment.confirmedManuallyNote;
    delete o.payment.confirmedManually;
  }
  return o;
}

/** Visão do painel (igual a painel/pedidos/[id]/page.tsx). */
function painel(p: Doc, c: Doc | null) {
  const custos = c as CustosInternos | null;
  const pay = p.payment as Record<string, unknown> | undefined;
  const delivery = comCustosInternos(p.delivery as object, custos) as Record<string, unknown>;
  delete delivery.uberQuoteId;
  return {
    timeline: juntarTimeline(p.timeline as EventoTimeline[], custos?.timeline),
    delivery,
    pagoPorFora: pagoPorFora(pay),
    by: custos?.confirmedManuallyBy || pay?.confirmedManuallyBy || undefined,
    note: custos?.confirmedManuallyNote || pay?.confirmedManuallyNote || undefined,
  };
}

describe('migração dos custos internos dos pedidos antigos', () => {
  it.each(CASOS)('%s: cliente e painel veem o mesmo, campos saem do pedido', (_, pedido, custos) => {
    const antes = clone(pedido);
    const { pedido: depois, custos: custosDepois, m } = aplicar(pedido, custos);
    expect(pedido).toEqual(antes); // não muda a entrada

    // Campos que o cliente vê (e status, updatedAt, clientIp, prova...) iguais.
    expect(semMovidos(depois)).toEqual(semMovidos(antes));
    expect(depois.status).toBe(antes.status);
    expect(depois.updatedAt).toEqual(antes.updatedAt);
    expect(
      Object.keys(m.pedido).some(k => /^(status|updatedAt|clientIp|addressKey|cpfHash)$|proof|courierPhone$/.test(k)),
    ).toBe(false);

    // Mesmo histórico para o cliente.
    expect(customerTimeline(depois.timeline as EventoTimeline[])).toEqual(
      customerTimeline(antes.timeline as EventoTimeline[]),
    );
    expect(customerCancelReason(depois.timeline as EventoTimeline[])).toEqual(
      customerCancelReason(antes.timeline as EventoTimeline[]),
    );
    // No pedido só sobra o que eventoParaPedido deixaria.
    for (const e of depois.timeline as EventoTimeline[]) {
      expect(eventoParaPedido(e)).toEqual({ status: e.status, at: e.at, ...(e.note ? { note: e.note } : {}) });
    }

    // Painel: mesma entrega com custos, mesmo histórico completo, mesmo "pago por fora".
    expect(painel(depois, custosDepois)).toEqual(painel(antes, custos));

    // Nada de custo nem nota no pedido.
    const d = depois.delivery as Record<string, unknown>;
    for (const k of MOVIDOS) expect(d).not.toHaveProperty(k);
    expect(depois.payment as Doc).not.toHaveProperty('confirmedManuallyBy');
    expect(depois.payment as Doc).not.toHaveProperty('confirmedManuallyNote');
    expect((depois.payment as Doc).confirmedManually).toBe(true);
    expect(JSON.stringify(depois.timeline)).not.toMatch(/equipe@loja|tx_|R\$ 18|conferido/);

    // Segunda vez não muda nada.
    expect(semMudanca(migrarPedido(depois, custosDepois))).toBe(true);
  });

  it('custos já gravados valem mais; listas somam sem repetir', () => {
    const { custos } = aplicar(PEDIDO_ANTIGO, CUSTOS_PARCIAL as Doc);
    const c = custos as CustosInternos;
    expect(c.uberFinalFeeCents).toBe(1900);
    expect(c.realPriceCents).toBe(1800);
    expect(c.confirmedManuallyBy).toBe('uid_outro');
    expect(c.confirmedManuallyNote).toBe('pagou no balcão');
    expect(c.uberReturnFees).toEqual({
      ret_1: { feeCents: 950, fromFeeCents: 1600, fromShippingCostCents: 1500 },
      ret_0: { feeCents: 100 },
    });
    expect(c.uberRefunds).toEqual([
      { deliveryId: 'del_1', cents: 900 },
      { deliveryId: 'del_2', cents: 1900 },
    ]);
    // Ligação gravada para outra corrida é velha: fica a da corrida atual.
    expect(c.courierCall).toEqual({ deliveryId: 'del_2', phone: '+5511988887777', pin: '1234' });
    expect(c.timeline?.[0].note).toBe('Pedido conferido pela equipe');

    const repetido = migrarPedido({ delivery: { uberRefunds: [{ deliveryId: 'del_2', cents: 1900 }] } }, c as Doc);
    expect(repetido.custos).toEqual({});
    expect(repetido.pedido).toEqual({ 'delivery.uberRefunds': APAGAR });
  });

  it('ligação da mesma corrida já em custos vale mais', () => {
    const custos = { courierCall: { deliveryId: 'del_2', phone: '+5511911112222' } };
    const { m } = aplicar(PEDIDO_ANTIGO, custos);
    expect(m.custos).not.toHaveProperty('courierCall');
    expect(m.pedido['delivery.courierCallPhone']).toBe(APAGAR);
  });

  it('pedido novo (já no formato) não muda', () => {
    const novo = {
      status: 'shipped',
      payment: { method: 'pix', confirmedManually: true },
      selectedShipping: { carrier: 'correios', priceCents: 2000 },
      delivery: {
        carrier: 'correios',
        priceCents: 2000,
        courierPhone: '+5511999990000',
        courierCallPhone: null,
        uberReturn: { id: 'ret_1', status: 'x' },
      },
      timeline: [tl('created', 'Pedido criado'), tl('paid'), tl('cancelled', 'Estorno')],
    };
    expect(semMudanca(migrarPedido(novo, null))).toBe(true);
    expect(semMudanca(migrarPedido({}, null))).toBe(true);
  });

  it('volta sem id: taxas ficam e o aviso sai', () => {
    const m = migrarPedido({ delivery: { uberReturn: { feeCents: 10 } } }, null);
    expect(semMudanca(m)).toBe(true);
    expect(m.avisos).toHaveLength(1);
  });

  it('cópia de eventoParaPedido no script dá o mesmo que a do site', () => {
    const notas = [
      undefined,
      '',
      '  ',
      'Pedido criado',
      ' PIX gerado ',
      'Cartão no site (2x)',
      'Checkout cartão iniciado (1x)',
      'Estorno de R$ 5',
      'Entregue via Uber Direct',
      'Entrega Uber Direct cancelada',
      'Pagamento recebido depois do vencimento',
      'Contestação aberta',
      'Produto esgotado',
      'x'.repeat(400),
      'Uber Direct: custo R$ 1',
      'Pacote de volta na loja',
    ];
    for (const status of ['created', 'paid', 'cancelled', 'shipped', 'refunded', 'desconhecido']) {
      for (const note of notas) {
        const e = { status, at: '2026-01-01T00:00:00.000Z', note };
        expect(copia(e)).toEqual(eventoParaPedido(e));
      }
    }
  });
});
