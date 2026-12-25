import { isSale, saleMs, salesSummary, type ReportOrder } from '@/lib/orders/relatorio';
import { dayBr } from '@/lib/utils/format';

/**
 * Vendas do Início por período: um mês ("2026-12") ou um ano ("2026"), no
 * calendário de Brasília e pelo dia do pagamento, com as mesmas regras dos
 * Relatórios (resumoVendas): pedido de teste e devolução total não contam,
 * troca soma só a diferença paga.
 */
export type Period = string;

export interface Slice {
  chave: string;
  revenue: number;
  orders: number;
}

export interface TopPiece {
  productId: string;
  name: string;
  image?: string;
  qty: number;
  revenue: number;
}

type OrderWithItems = ReportOrder & {
  createdAt?: unknown;
  items: Array<{ productId: string; productName: string; unitPrice: number; quantity: number; image?: string }>;
};

export const isYearPeriod = (p: Period) => p.length === 4;

const DAY_MS = 86_400_000;

/** Dia (AAAA-MM-DD) ou mês (AAAA-MM) de Brasília em que o pedido foi pago. */
const saleSlice = (o: OrderWithItems, yearly: boolean) => dayBr(new Date(saleMs(o))).slice(0, yearly ? 7 : 10);

/** Mês (ou ano) de hoje em Brasília. */
export function currentPeriod(now: Date, yearly = false): Period {
  return dayBr(now).slice(0, yearly ? 4 : 7);
}

/** Desloca o período em `n` meses (ou anos, se for um ano). */
export function shiftPeriod(p: Period, n: number): Period {
  if (isYearPeriod(p)) return String(Number(p) + n);
  const total = Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** O mesmo mês do ano anterior; para um ano, o ano anterior. */
export const samePeriodLastYear = (p: Period): Period => (isYearPeriod(p) ? shiftPeriod(p, -1) : shiftPeriod(p, -12));

const startIso = (p: Period) => new Date(`${isYearPeriod(p) ? `${p}-01` : p}-01T00:00:00-03:00`).toISOString();

/** Janela do período em ISO UTC: do dia 1º à meia-noite até o início do seguinte (exclusivo). */
export function periodRange(p: Period): { inicio: string; fim: string } {
  return { inicio: startIso(p), fim: startIso(shiftPeriod(p, 1)) };
}

/** Dias do mês ("2026-12-01"...) ou meses do ano ("2026-01"...). */
export function periodSlices(p: Period): string[] {
  if (isYearPeriod(p)) return Array.from({ length: 12 }, (_, i) => `${p}-${String(i + 1).padStart(2, '0')}`);
  const days = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${p}-${String(i + 1).padStart(2, '0')}`);
}

/** Pedidos pagos dentro do período (o resto é ignorado). */
export function ordersInPeriod<T extends OrderWithItems>(orders: T[], p: Period): T[] {
  return orders.filter(o => saleSlice(o, false).startsWith(p));
}

/**
 * Vendas de cada dia do mês (ou de cada mês do ano). A soma das fatias bate
 * com resumoVendas do período inteiro.
 */
export function salesBySlice(orders: OrderWithItems[], p: Period): Slice[] {
  const yearly = isYearPeriod(p);
  const groups = new Map<string, OrderWithItems[]>();
  for (const o of orders) {
    const key = saleSlice(o, yearly);
    const group = groups.get(key);
    if (group) group.push(o);
    else groups.set(key, [o]);
  }
  return periodSlices(p).map(sliceKey => {
    const r = salesSummary(groups.get(sliceKey) ?? []);
    return { chave: sliceKey, revenue: r.revenue, orders: r.orders };
  });
}

/** Total vendido até cada fatia, inclusive. */
export function cumulativeSum(slices: Slice[]): number[] {
  let sum = 0;
  return slices.map(f => (sum += f.revenue));
}

/** Fatia que mais vendeu (a primeira, no empate); null sem venda. */
export function bestSlice(slices: Slice[]): Slice | null {
  return slices.reduce<Slice | null>((m, f) => (f.revenue > 0 && (!m || f.revenue > m.revenue) ? f : m), null);
}

/** Peça que mais saiu em unidades (desempate pelo valor), sem trocas. */
export function findTopPiece(orders: OrderWithItems[]): TopPiece | null {
  const pieces = new Map<string, TopPiece>();
  for (const o of orders.filter(isSale)) {
    for (const i of o.items) {
      const p = pieces.get(i.productId) ?? {
        productId: i.productId,
        name: i.productName,
        image: i.image,
        qty: 0,
        revenue: 0,
      };
      p.qty += i.quantity;
      p.revenue += i.unitPrice * i.quantity;
      p.image ??= i.image;
      pieces.set(i.productId, p);
    }
  }
  return [...pieces.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)[0] ?? null;
}

/** Quantos pedidos foram pagos no PIX e quantos no cartão. */
export function paymentMethods(orders: OrderWithItems[]): { pix: number; cartao: number } {
  const sales = orders.filter(isSale);
  const card = sales.filter(o => (o.payment as { method?: string } | undefined)?.method === 'card').length;
  return { pix: sales.length - card, cartao: card };
}

/** A venda mais recente (sem teste, troca nem devolução total). */
export function latestSale<T extends OrderWithItems>(orders: T[]): T | null {
  return orders.filter(isSale).reduce<T | null>((u, o) => (!u || saleMs(o) > saleMs(u) ? o : u), null);
}

/** Dias corridos entre duas datas no calendário de Brasília. */
export function daysBetween(before: Date, after: Date): number {
  return Math.round((Date.parse(dayBr(after)) - Date.parse(dayBr(before))) / DAY_MS);
}
