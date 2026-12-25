import { acumulado, deslocarPeriodo, ehAno, type Fatia, type Periodo } from '@/lib/orders/vendasPeriodo';
import { plural } from '@/lib/shared/plural';
import { formatCurrency } from '@/lib/utils/format';

/** Frases do resumo de vendas do Início, em português do dia a dia. */

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "dezembro" a partir de "2026-12" (ou de "2026-12-25"). */
export const nomeDoMes = (p: string) => MESES[Number(p.slice(5, 7)) - 1];
export const mesCurto = (p: string) => MESES_CURTOS[Number(p.slice(5, 7)) - 1];

/** "dezembro de 2026", "dezembro" ou "2026". */
export function nomeDoPeriodo(p: Periodo, comAno = true): string {
  if (ehAno(p)) return p;
  return comAno ? `${nomeDoMes(p)} de ${p.slice(0, 4)}` : nomeDoMes(p);
}

/** "sexta-feira, 12 de dezembro" (dia em AAAA-MM-DD). */
export function diaPorExtenso(dia: string, comSemana = true): string {
  const d = new Date(`${dia}T12:00:00-03:00`);
  const semana = comSemana
    ? `${d.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' })}, `
    : '';
  return `${semana}${Number(dia.slice(8, 10))} de ${nomeDoMes(dia)}`;
}

/** "2 pedidos, R$ 380,00" ou "nenhuma venda". */
export function pedidosEValor(orders: number, revenue: number): string {
  if (orders === 0 && revenue === 0) return 'nenhuma venda';
  return orders === 0 ? formatCurrency(revenue) : `${plural(orders, 'pedido', 'pedidos')}, ${formatCurrency(revenue)}`;
}

/** "Há 12 dias", "Ontem", "Hoje". */
export function haQuantoTempo(dias: number): string {
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

/** Título curto em cima do número grande: "Dezembro até agora", "Em novembro de 2026". */
export function tituloDoPeriodo(p: Periodo, ehAtual: boolean): string {
  return ehAtual ? `${maiuscula(nomeDoPeriodo(p, false))} até agora` : `Em ${nomeDoPeriodo(p)}`;
}

interface Comparacao {
  periodo: Periodo;
  ehAtual: boolean;
  /** Dia de hoje em Brasília (AAAA-MM-DD). */
  hoje: string;
  /** Total vendido no período escolhido. */
  total: number;
  /** Fatias do período anterior (dias do mês ou meses do ano). */
  anterior: Fatia[];
  /** Mesmo mês do ano passado, na visão do mês. */
  anoPassado: { revenue: number; orders: number } | null;
}

/**
 * Uma frase que dá referência ao número grande, sem julgar: o período
 * anterior inteiro, até onde ele tinha chegado nesta altura, ou o mesmo mês
 * do ano passado. Null quando não há com o que comparar.
 */
export function fraseDeComparacao({ periodo, ehAtual, hoje, total, anterior, anoPassado }: Comparacao): string | null {
  const ano = ehAno(periodo);
  const nomeAnterior = nomeDoPeriodo(deslocarPeriodo(periodo, -1), false);
  const totalAnterior = anterior.reduce((s, f) => s + f.revenue, 0);
  const doAnoPassado =
    !ano && anoPassado && anoPassado.revenue > 0
      ? `Em ${nomeDoPeriodo(deslocarPeriodo(periodo, -12))} foram ${formatCurrency(anoPassado.revenue)} em ${plural(anoPassado.orders, 'pedido', 'pedidos')}.`
      : null;
  if (totalAnterior === 0) return doAnoPassado;

  if (!ehAtual) {
    const diferenca = total - totalAnterior;
    if (diferenca === 0) return `O mesmo que ${nomeAnterior}.`;
    return `${formatCurrency(Math.abs(diferenca))} a ${diferenca > 0 ? 'mais' : 'menos'} que ${nomeAnterior}.`;
  }

  if (total >= totalAnterior && total > 0) {
    return `Já passou ${nomeAnterior} inteiro, que fechou em ${formatCurrency(totalAnterior)}.`;
  }

  // Até onde o período anterior tinha chegado nesta mesma altura.
  const posicao = ano ? Number(hoje.slice(5, 7)) : Number(hoje.slice(8, 10));
  const ateAqui = acumulado(anterior)[Math.min(posicao, anterior.length) - 1] ?? 0;
  const fechou = `${maiuscula(nomeAnterior)} inteiro fechou em ${formatCurrency(totalAnterior)}.`;
  if (ateAqui === 0 || ateAqui === totalAnterior) return fechou;
  const altura = ano ? `até ${nomeDoMes(hoje)}` : `até o dia ${posicao}`;
  return `Em ${nomeAnterior}, ${altura}, tinham sido ${formatCurrency(ateAqui)}. ${fechou}`;
}
