import { FieldPath, Timestamp } from 'firebase-admin/firestore';

import { db } from './db';
import { resumoVendas, STATUS_PAGOS, type PedidoRelatorio } from '../../src/lib/orders/relatorio';
import { pedidosDoPeriodo, periodoAtual } from '../../src/lib/orders/vendasPeriodo';

/**
 * Vendas de mentira para o Início do painel: pedidos pagos espalhados por
 * vários meses, só nos emuladores e só para quem chama (o seed padrão não
 * muda). Sempre os mesmos pedidos para o mesmo dia: o sorteio tem semente.
 *
 *  - muitas: 14 meses de vendas, mais em novembro e dezembro.
 *  - poucas: 3 pedidos neste mês e alguns nos meses anteriores.
 *  - mesVazio: nada neste mês; a última venda foi há umas semanas.
 */
export type Cenario = 'muitas' | 'poucas' | 'mesVazio';

const PREFIXO = 'e2e-vendas-';
const PRODUTOS = [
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
const CLIENTES = [
  'Maria Souza',
  'Ana Prado',
  'Lúcia Ramos',
  'Helena Prates',
  'Rita Campos',
  'Vera Lins',
  'Carla Teles',
  'Marta Vidal',
];
const MS_DIA = 86_400_000;

/** Sorteio com semente (mulberry32): o mesmo cenário dá os mesmos pedidos. */
function sorteio(semente: number) {
  let a = semente;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Meio-dia de Brasília do dia `dias` atrás, mais `minutos`. */
const momento = (agora: Date, dias: number, minutos = 0) =>
  new Date(
    Date.parse(`${agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}T09:00:00-03:00`) -
      dias * MS_DIA +
      minutos * 60_000,
  );

/** Dias atrás de cada venda do cenário. */
function diasDasVendas(cenario: Cenario, agora: Date, aleatorio: () => number): number[] {
  const diaDoMes = Number(agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(8, 10));
  if (cenario === 'poucas') {
    return [
      diaDoMes - 2,
      Math.max(0, diaDoMes - 9),
      Math.max(0, diaDoMes - 17),
      diaDoMes + 6,
      diaDoMes + 21,
      diaDoMes + 40,
      diaDoMes + 352,
      diaDoMes + 360,
    ];
  }
  if (cenario === 'mesVazio') return [diaDoMes + 9, diaDoMes + 23, diaDoMes + 47, diaDoMes + 355];
  const dias: number[] = [];
  for (let d = 0; d < 425; d++) {
    const mes = momento(agora, d).getMonth();
    const chance = mes >= 10 ? 0.62 : mes === 4 ? 0.5 : 0.32;
    if (aleatorio() < chance) dias.push(d);
    if (aleatorio() < chance / 3) dias.push(d);
  }
  return dias;
}

/** Grava os pedidos do cenário. Devolve o total e os pedidos deste mês. */
export async function semearVendas(
  cenario: Cenario,
  agora = new Date(),
): Promise<{ totalDoMes: number; pedidosDoMes: number }> {
  const aleatorio = sorteio(cenario.length * 7919);
  const cliente = await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get();
  const userId = cliente.docs[0]?.id ?? 'e2e-cliente';
  const mesAtual = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  let totalDoMes = 0;
  let pedidosDoMes = 0;
  let lote = db().batch();
  let noLote = 0;

  for (const [n, dias] of diasDasVendas(cenario, agora, aleatorio).entries()) {
    const pagoEm = momento(agora, dias, Math.floor(aleatorio() * 600));
    if (pagoEm.getTime() > agora.getTime()) continue;
    const itens = PRODUTOS.filter(() => aleatorio() < 0.35);
    const escolhidos = itens.length ? itens.slice(0, 2) : [PRODUTOS[Math.floor(aleatorio() * 3)]];
    const items = escolhidos.map(p => ({
      productId: p.productId,
      productName: p.productName,
      sku: `${p.productId}_v1`,
      unitPrice: p.unitPrice,
      image: '/hero-mikma.jpg',
      quantity: p.productId === 'p4' ? 2 : aleatorio() < 0.15 ? 2 : 1,
      variant: { id: 'v1', size: p.size, fabric: 'Malha', color: p.color, colorName: p.colorName },
    }));
    const frete = aleatorio() < 0.4 ? 0 : 2490;
    const totalCents = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0) + frete;
    const status = dias === 0 && n % 2 === 0 ? 'paid' : dias <= 2 ? 'preparing' : dias <= 6 ? 'shipped' : 'delivered';
    const criadoEm = new Date(pagoEm.getTime() - 4 * 60_000).toISOString();
    if (pagoEm.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).startsWith(mesAtual)) {
      totalDoMes += totalCents;
      pedidosDoMes += 1;
    }
    lote.set(
      db()
        .collection('orders')
        .doc(`${PREFIXO}${cenario}-${String(n).padStart(4, '0')}`),
      {
        userId,
        customerName: CLIENTES[n % CLIENTES.length],
        customerEmail: 'cliente@e2e.mikma',
        status,
        totalCents,
        shippingCents: frete,
        items,
        createdAt: criadoEm,
        updatedAt: criadoEm,
        payment: {
          method: aleatorio() < 0.75 ? 'pix' : 'card',
          txId: `${PREFIXO}tx-${n}`,
          paidAt: Timestamp.fromDate(pagoEm),
        },
        delivery: { carrier: 'correios_pac', priceCents: frete, estimatedDays: 5 },
        address: {
          cep: '89010000',
          street: 'Rua XV de Novembro',
          number: '100',
          neighborhood: 'Centro',
          city: 'Blumenau',
          state: 'SC',
        },
        timeline: [
          { status: 'created', at: criadoEm },
          { status: 'paid', at: pagoEm.toISOString() },
        ],
      },
    );
    if (++noLote === 400) {
      await lote.commit();
      lote = db().batch();
      noLote = 0;
    }
  }
  await lote.commit();
  return { totalDoMes, pedidosDoMes };
}

/** Apaga todos os pedidos que semearVendas gravou. */
export async function apagarVendas() {
  const snap = await db()
    .collection('orders')
    .where(FieldPath.documentId(), '>=', PREFIXO)
    .where(FieldPath.documentId(), '<', `${PREFIXO}\uf8ff`)
    .get();
  const lotes = [];
  for (let i = 0; i < snap.docs.length; i += 400) {
    const lote = db().batch();
    snap.docs.slice(i, i + 400).forEach(d => lote.delete(d.ref));
    lotes.push(lote.commit());
  }
  await Promise.all(lotes);
}

/**
 * Total do mês como a tela calcula, lendo TODOS os pedidos pagos do banco:
 * outros testes da rodada também criam pedidos pagos hoje.
 */
export async function totaisDoMesNoBanco(): Promise<{ totalDoMes: number; pedidosDoMes: number }> {
  const snap = await db()
    .collection('orders')
    .where('status', 'in', [...STATUS_PAGOS])
    .get();
  // Como a tela: só pagamento com data gravada pelo servidor (Timestamp). Alguns
  // testes antigos gravam paidAt como texto, coisa que a loja nunca faz.
  const pedidos = snap.docs
    .filter(d => d.get('payment.paidAt') instanceof Timestamp)
    .map(d => ({ id: d.id, ...d.data() }) as unknown as PedidoRelatorio);
  const resumo = resumoVendas(pedidosDoPeriodo(pedidos, periodoAtual(new Date())));
  return { totalDoMes: resumo.revenue, pedidosDoMes: resumo.orders };
}
