import { FieldPath, Timestamp } from 'firebase-admin/firestore';

import { db } from './db';
import { ordersInPeriod, currentPeriod } from '../../src/lib/orders/periodSales';
import { salesSummary, PAID_STATUSES, type ReportOrder } from '../../src/lib/orders/report';

/**
 * Vendas de mentira para o Início do painel: pedidos pagos espalhados por
 * vários meses, só nos emuladores e só para quem chama (o seed padrão não
 * muda). Sempre os mesmos pedidos para o mesmo dia: o sorteio tem semente.
 *
 *  - muitas: 14 meses de vendas, mais em novembro e dezembro.
 *  - poucas: 3 pedidos neste mês e alguns nos meses anteriores.
 *  - mesVazio: nada neste mês; a última venda foi há umas semanas.
 */
export type Scenario = 'muitas' | 'poucas' | 'mesVazio';

const PREFIX = 'e2e-vendas-';
const PRODUCTS = [
  {
    productId: 'p1',
    productName: 'Lençol Casal Malha Branco',
    unitPrice: 18990,
    size: 'casal',
    color: '#F5F1EA',
    colorName: 'Branco',
  },
  {
    productId: 'p2',
    productName: 'Lençol Queen Malha Areia',
    unitPrice: 25990,
    size: 'queen',
    color: '#D9C7A8',
    colorName: 'Areia',
  },
  {
    productId: 'p3',
    productName: 'Jogo de Cama King Malha Cinza',
    unitPrice: 39990,
    size: 'king',
    color: '#B8B8B4',
    colorName: 'Cinza',
  },
  {
    productId: 'p4',
    productName: 'Fronha Avulsa Malha Azul',
    unitPrice: 3990,
    size: 'unico',
    color: '#9DB0C2',
    colorName: 'Azul',
  },
];
const CUSTOMERS = [
  'Maria Souza',
  'Ana Prado',
  'Lúcia Ramos',
  'Helena Prates',
  'Rita Campos',
  'Vera Lins',
  'Carla Teles',
  'Marta Vidal',
];
const DAY_MS = 86_400_000;

/** Sorteio com semente (mulberry32): o mesmo cenário dá os mesmos pedidos. */
function seededRandom(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Meio-dia de Brasília do dia `dias` atrás, mais `minutos`. */
const moment = (now: Date, days: number, minutes = 0) =>
  new Date(
    Date.parse(`${now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}T09:00:00-03:00`) -
      days * DAY_MS +
      minutes * 60_000,
  );

/** Uns minutos atrás, sem passar para ontem: venda de hoje existe a qualquer hora. */
const earlierToday = (now: Date, minutes: number) =>
  new Date(Math.max(moment(now, 0, -539).getTime(), now.getTime() - minutes * 60_000));

/** Dias atrás de cada venda do cenário. */
function saleDays(scenario: Scenario, now: Date, random: () => number): number[] {
  const dayOfMonth = Number(now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(8, 10));
  if (scenario === 'poucas') {
    return [
      dayOfMonth - 2,
      Math.max(0, dayOfMonth - 9),
      Math.max(0, dayOfMonth - 17),
      dayOfMonth + 6,
      dayOfMonth + 21,
      dayOfMonth + 40,
      dayOfMonth + 352,
      dayOfMonth + 360,
    ];
  }
  if (scenario === 'mesVazio') return [dayOfMonth + 9, dayOfMonth + 23, dayOfMonth + 47, dayOfMonth + 355];
  // Hoje sempre vende: no dia 1º o mês ficava sem nenhuma venda e o teste caía.
  const days: number[] = [0, 0];
  for (let d = 1; d < 425; d++) {
    const month = moment(now, d).getMonth();
    const chance = month >= 10 ? 0.62 : month === 4 ? 0.5 : 0.32;
    if (random() < chance) days.push(d);
    if (random() < chance / 3) days.push(d);
  }
  return days;
}

/** Grava os pedidos do cenário. Devolve o total e os pedidos deste mês. */
export async function seedSales(
  scenario: Scenario,
  now = new Date(),
): Promise<{ totalDoMes: number; pedidosDoMes: number }> {
  const random = seededRandom(scenario.length * 7919);
  const customer = await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get();
  const userId = customer.docs[0]?.id ?? 'e2e-cliente';
  const currentMonth = now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  let monthTotal = 0;
  let monthOrders = 0;
  let batch = db().batch();
  let inBatch = 0;

  for (const [n, days] of saleDays(scenario, now, random).entries()) {
    const atRandom = moment(now, days, Math.floor(random() * 600));
    const paidAt = days === 0 ? earlierToday(now, n + 1) : atRandom;
    if (paidAt.getTime() > now.getTime()) continue;
    const picked = PRODUCTS.filter(() => random() < 0.35);
    const chosen = picked.length ? picked.slice(0, 2) : [PRODUCTS[Math.floor(random() * 3)]];
    const items = chosen.map(p => ({
      productId: p.productId,
      productName: p.productName,
      sku: `${p.productId}_v1`,
      unitPrice: p.unitPrice,
      image: '/hero-mikma.jpg',
      quantity: p.productId === 'p4' ? 2 : random() < 0.15 ? 2 : 1,
      variant: { id: 'v1', size: p.size, fabric: 'Malha', color: p.color, colorName: p.colorName },
    }));
    const shipping = random() < 0.4 ? 0 : 2490;
    const totalCents = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0) + shipping;
    const status = days === 0 && n % 2 === 0 ? 'paid' : days <= 2 ? 'preparing' : days <= 6 ? 'shipped' : 'delivered';
    const createdAt = new Date(paidAt.getTime() - 4 * 60_000).toISOString();
    if (paidAt.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).startsWith(currentMonth)) {
      monthTotal += totalCents;
      monthOrders += 1;
    }
    batch.set(
      db()
        .collection('orders')
        .doc(`${PREFIX}${scenario}-${String(n).padStart(4, '0')}`),
      {
        userId,
        customerName: CUSTOMERS[n % CUSTOMERS.length],
        customerEmail: 'cliente@e2e.mikma',
        status,
        totalCents,
        shippingCents: shipping,
        items,
        createdAt,
        updatedAt: createdAt,
        payment: {
          method: random() < 0.75 ? 'pix' : 'card',
          txId: `${PREFIX}tx-${n}`,
          paidAt: Timestamp.fromDate(paidAt),
        },
        delivery: { carrier: 'correios_pac', priceCents: shipping, estimatedDays: 5 },
        address: {
          cep: '89010000',
          street: 'Rua XV de Novembro',
          number: '100',
          neighborhood: 'Centro',
          city: 'Blumenau',
          state: 'SC',
        },
        timeline: [
          { status: 'created', at: createdAt },
          { status: 'paid', at: paidAt.toISOString() },
        ],
      },
    );
    if (++inBatch === 400) {
      await batch.commit();
      batch = db().batch();
      inBatch = 0;
    }
  }
  await batch.commit();
  return { totalDoMes: monthTotal, pedidosDoMes: monthOrders };
}

/** Apaga todos os pedidos que semearVendas gravou. */
export async function deleteSales() {
  const snap = await db()
    .collection('orders')
    .where(FieldPath.documentId(), '>=', PREFIX)
    .where(FieldPath.documentId(), '<', `${PREFIX}\uf8ff`)
    .get();
  const batches = [];
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db().batch();
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    batches.push(batch.commit());
  }
  await Promise.all(batches);
}

/**
 * Total do mês como a tela calcula, lendo TODOS os pedidos pagos do banco:
 * outros testes da rodada também criam pedidos pagos hoje.
 */
export async function monthTotalsInDb(): Promise<{ totalDoMes: number; pedidosDoMes: number }> {
  const snap = await db()
    .collection('orders')
    .where('status', 'in', [...PAID_STATUSES])
    .get();
  // Como a tela: só pagamento com data gravada pelo servidor (Timestamp). Alguns
  // testes antigos gravam paidAt como texto, coisa que a loja nunca faz.
  const orders = snap.docs
    .filter(d => d.get('payment.paidAt') instanceof Timestamp)
    .map(d => ({ id: d.id, ...d.data() }) as unknown as ReportOrder);
  const summary = salesSummary(ordersInPeriod(orders, currentPeriod(new Date())));
  return { totalDoMes: summary.revenue, pedidosDoMes: summary.orders };
}
