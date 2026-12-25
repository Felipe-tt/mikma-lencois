import { ehVenda, msDaVenda, resumoVendas, type PedidoRelatorio } from '@/lib/orders/relatorio';
import { diaBr } from '@/lib/utils/format';

/**
 * Vendas do Início por período: um mês ("2026-12") ou um ano ("2026"), no
 * calendário de Brasília e pelo dia do pagamento, com as mesmas regras dos
 * Relatórios (resumoVendas): pedido de teste e devolução total não contam,
 * troca soma só a diferença paga.
 */
export type Periodo = string;

export interface Fatia {
  chave: string;
  revenue: number;
  orders: number;
}

export interface PecaMaisVendida {
  productId: string;
  name: string;
  image?: string;
  qty: number;
  revenue: number;
}

type PedidoComItens = PedidoRelatorio & {
  createdAt?: unknown;
  items: Array<{ productId: string; productName: string; unitPrice: number; quantity: number; image?: string }>;
};

export const ehAno = (p: Periodo) => p.length === 4;

const MS_DIA = 86_400_000;

/** Dia (AAAA-MM-DD) ou mês (AAAA-MM) de Brasília em que o pedido foi pago. */
const fatiaDaVenda = (o: PedidoComItens, ano: boolean) => diaBr(new Date(msDaVenda(o))).slice(0, ano ? 7 : 10);

/** Mês (ou ano) de hoje em Brasília. */
export function periodoAtual(agora: Date, ano = false): Periodo {
  return diaBr(agora).slice(0, ano ? 4 : 7);
}

/** Desloca o período em `n` meses (ou anos, se for um ano). */
export function deslocarPeriodo(p: Periodo, n: number): Periodo {
  if (ehAno(p)) return String(Number(p) + n);
  const total = Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** O mesmo mês do ano anterior; para um ano, o ano anterior. */
export const mesmoPeriodoAnoPassado = (p: Periodo): Periodo =>
  ehAno(p) ? deslocarPeriodo(p, -1) : deslocarPeriodo(p, -12);

const inicioIso = (p: Periodo) => new Date(`${ehAno(p) ? `${p}-01` : p}-01T00:00:00-03:00`).toISOString();

/** Janela do período em ISO UTC: do dia 1º à meia-noite até o início do seguinte (exclusivo). */
export function intervaloDoPeriodo(p: Periodo): { inicio: string; fim: string } {
  return { inicio: inicioIso(p), fim: inicioIso(deslocarPeriodo(p, 1)) };
}

/** Dias do mês ("2026-12-01"...) ou meses do ano ("2026-01"...). */
export function fatiasDoPeriodo(p: Periodo): string[] {
  if (ehAno(p)) return Array.from({ length: 12 }, (_, i) => `${p}-${String(i + 1).padStart(2, '0')}`);
  const dias = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: dias }, (_, i) => `${p}-${String(i + 1).padStart(2, '0')}`);
}

/** Pedidos pagos dentro do período (o resto é ignorado). */
export function pedidosDoPeriodo<T extends PedidoComItens>(pedidos: T[], p: Periodo): T[] {
  return pedidos.filter(o => fatiaDaVenda(o, false).startsWith(p));
}

/**
 * Vendas de cada dia do mês (ou de cada mês do ano). A soma das fatias bate
 * com resumoVendas do período inteiro.
 */
export function vendasPorFatia(pedidos: PedidoComItens[], p: Periodo): Fatia[] {
  const ano = ehAno(p);
  const grupos = new Map<string, PedidoComItens[]>();
  for (const o of pedidos) {
    const chave = fatiaDaVenda(o, ano);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(o);
    else grupos.set(chave, [o]);
  }
  return fatiasDoPeriodo(p).map(chave => {
    const r = resumoVendas(grupos.get(chave) ?? []);
    return { chave, revenue: r.revenue, orders: r.orders };
  });
}

/** Total vendido até cada fatia, inclusive. */
export function acumulado(fatias: Fatia[]): number[] {
  let soma = 0;
  return fatias.map(f => (soma += f.revenue));
}

/** Fatia que mais vendeu (a primeira, no empate); null sem venda. */
export function melhorFatia(fatias: Fatia[]): Fatia | null {
  return fatias.reduce<Fatia | null>((m, f) => (f.revenue > 0 && (!m || f.revenue > m.revenue) ? f : m), null);
}

/** Peça que mais saiu em unidades (desempate pelo valor), sem trocas. */
export function pecaMaisVendida(pedidos: PedidoComItens[]): PecaMaisVendida | null {
  const pecas = new Map<string, PecaMaisVendida>();
  for (const o of pedidos.filter(ehVenda)) {
    for (const i of o.items) {
      const p = pecas.get(i.productId) ?? {
        productId: i.productId,
        name: i.productName,
        image: i.image,
        qty: 0,
        revenue: 0,
      };
      p.qty += i.quantity;
      p.revenue += i.unitPrice * i.quantity;
      p.image ??= i.image;
      pecas.set(i.productId, p);
    }
  }
  return [...pecas.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)[0] ?? null;
}

/** Quantos pedidos foram pagos no PIX e quantos no cartão. */
export function formasDePagamento(pedidos: PedidoComItens[]): { pix: number; cartao: number } {
  const vendas = pedidos.filter(ehVenda);
  const cartao = vendas.filter(o => (o.payment as { method?: string } | undefined)?.method === 'card').length;
  return { pix: vendas.length - cartao, cartao };
}

/** A venda mais recente (sem teste, troca nem devolução total). */
export function ultimaVenda<T extends PedidoComItens>(pedidos: T[]): T | null {
  return pedidos.filter(ehVenda).reduce<T | null>((u, o) => (!u || msDaVenda(o) > msDaVenda(u) ? o : u), null);
}

/** Dias corridos entre duas datas no calendário de Brasília. */
export function diasEntre(antes: Date, depois: Date): number {
  return Math.round((Date.parse(diaBr(depois)) - Date.parse(diaBr(antes))) / MS_DIA);
}
