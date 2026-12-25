import { cumulativeSum, shiftPeriod, isYearPeriod, type Slice, type Period } from '@/lib/orders/vendasPeriodo';
import { plural } from '@/lib/shared/plural';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

/** Frases do resumo de vendas do Início, em português do dia a dia. */

const MONTHS = [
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
const SHORT_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "dezembro" a partir de "2026-12" (ou de "2026-12-25"). */
export const monthName = (p: string) => MONTHS[Number(p.slice(5, 7)) - 1];
export const shortMonth = (p: string) => SHORT_MONTHS[Number(p.slice(5, 7)) - 1];

/** "dezembro de 2026", "dezembro" ou "2026". */
export function periodName(p: Period, withYear = true): string {
  if (isYearPeriod(p)) return p;
  return withYear ? `${monthName(p)} de ${p.slice(0, 4)}` : monthName(p);
}

/** "sexta-feira, 12 de dezembro" (dia em AAAA-MM-DD). */
export function dayInWords(day: string, withWeekday = true): string {
  const d = new Date(`${day}T12:00:00-03:00`);
  const weekday = withWeekday ? `${d.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: TIME_ZONE })}, ` : '';
  return `${weekday}${Number(day.slice(8, 10))} de ${monthName(day)}`;
}

/** "2 pedidos, R$ 380,00" ou "nenhuma venda". */
export function ordersAndValue(orders: number, revenue: number): string {
  if (orders === 0 && revenue === 0) return 'nenhuma venda';
  return orders === 0 ? formatCurrency(revenue) : `${plural(orders, 'pedido', 'pedidos')}, ${formatCurrency(revenue)}`;
}

/** "Há 12 dias", "Ontem", "Hoje". */
export function howLongAgo(days: number): string {
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

/** Título curto em cima do número grande: "Dezembro até agora", "Em novembro de 2026". */
export function periodTitle(p: Period, isCurrent: boolean): string {
  return isCurrent ? `${capitalize(periodName(p, false))} até agora` : `Em ${periodName(p)}`;
}

interface Comparison {
  periodo: Period;
  ehAtual: boolean;
  /** Dia de hoje em Brasília (AAAA-MM-DD). */
  hoje: string;
  /** Total vendido no período escolhido. */
  total: number;
  /** Fatias do período anterior (dias do mês ou meses do ano). */
  anterior: Slice[];
  /** Mesmo mês do ano passado, na visão do mês. */
  anoPassado: { revenue: number; orders: number } | null;
}

/**
 * Uma frase que dá referência ao número grande, sem julgar: o período
 * anterior inteiro, até onde ele tinha chegado nesta altura, ou o mesmo mês
 * do ano passado. Null quando não há com o que comparar.
 */
export function comparisonPhrase({ periodo, ehAtual, hoje, total, anterior, anoPassado }: Comparison): string | null {
  const isYear = isYearPeriod(periodo);
  const previousName = periodName(shiftPeriod(periodo, -1), false);
  const previousTotal = anterior.reduce((s, f) => s + f.revenue, 0);
  const fromLastYear =
    !isYear && anoPassado && anoPassado.revenue > 0
      ? `Em ${periodName(shiftPeriod(periodo, -12))} foram ${formatCurrency(anoPassado.revenue)} em ${plural(anoPassado.orders, 'pedido', 'pedidos')}.`
      : null;
  if (previousTotal === 0) return fromLastYear;

  if (!ehAtual) {
    const difference = total - previousTotal;
    if (difference === 0) return `O mesmo que ${previousName}.`;
    return `${formatCurrency(Math.abs(difference))} a ${difference > 0 ? 'mais' : 'menos'} que ${previousName}.`;
  }

  if (total >= previousTotal && total > 0) {
    return `Já passou ${previousName} inteiro, que fechou em ${formatCurrency(previousTotal)}.`;
  }

  // Até onde o período anterior tinha chegado nesta mesma altura.
  const position = isYear ? Number(hoje.slice(5, 7)) : Number(hoje.slice(8, 10));
  const untilNow = cumulativeSum(anterior)[Math.min(position, anterior.length) - 1] ?? 0;
  const closedText = `${capitalize(previousName)} inteiro fechou em ${formatCurrency(previousTotal)}.`;
  if (untilNow === 0 || untilNow === previousTotal) return closedText;
  const upTo = isYear ? `até ${monthName(hoje)}` : `até o dia ${position}`;
  return `Em ${previousName}, ${upTo}, tinham sido ${formatCurrency(untilNow)}. ${closedText}`;
}
