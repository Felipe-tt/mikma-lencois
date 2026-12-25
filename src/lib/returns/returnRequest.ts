/**
 * Pedido de troca ou devolução feito pelo próprio cliente, no pedido.
 * Política da loja (/trocas-e-devolucoes), contada da entrega:
 *  - troca ou devolução (tamanho, cor, desistência): até 7 dias, com as
 *    peças sem lavar e sem usar;
 *  - defeito: até 90 dias (CDC art. 26).
 */
import { isBusinessDay } from '@/lib/shipping/deliveryDate';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

const RETURN_DAYS = 7;
const DEFECT_DAYS = 90;

/** Data da entrega (ou, sem ela, do despacho ou da compra). */
function deliveredDate(order: Pick<Order, 'delivery' | 'createdAt'>): Date | null {
  const raw =
    (order.delivery as { deliveredAt?: unknown; dispatchedAt?: unknown } | undefined)?.deliveredAt ??
    (order.delivery as { dispatchedAt?: unknown } | undefined)?.dispatchedAt ??
    order.createdAt;
  let d: Date | null = null;
  if (typeof raw === 'string') d = new Date(raw);
  else if (raw && typeof raw === 'object' && 'toDate' in raw) d = (raw as { toDate: () => Date }).toDate();
  else if (raw && typeof raw === 'object' && '_seconds' in raw) {
    d = new Date((raw as { _seconds: number })._seconds * 1000);
  }
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/**
 * Último instante do prazo, contado como manda o Código Civil (art. 132):
 * dias corridos sem o dia da entrega, até o fim do último dia (horário de
 * Brasília); caindo em fim de semana ou feriado, vai até o próximo dia útil.
 * Antes contava horas exatas: entregue às 10h, o 7º dia acabava às 10h.
 */
export function deadlineEnd(delivered: Date, days: number): Date {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(delivered)
    .split('-')
    .map(Number);
  // Meio-dia UTC cai no mesmo dia em Brasília.
  const day = new Date(Date.UTC(y, m - 1, d + days, 12));
  while (!isBusinessDay(day)) day.setUTCDate(day.getUTCDate() + 1);
  // 23:59:59,999 em Brasília (UTC-3; sem horário de verão desde 2019).
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1, 3) - 1);
}

export const RETURN_OUT_OF_WINDOW = `Troca e devolução valem até ${RETURN_DAYS} dias depois da entrega. Se veio com defeito, escolha "Defeito".`;

type ReturnWindow =
  | { ok: true; /** Ainda dá troca ou devolução (7 dias). */ troca: boolean; trocaAte: Date; defeitoAte: Date }
  | { ok: false; reason: string };

/** O que ainda dá para pedir. Devolve o motivo quando não dá nada. */
export function returnWindow(order: Pick<Order, 'status' | 'delivery' | 'createdAt'>, now = new Date()): ReturnWindow {
  if (order.status !== 'delivered') return { ok: false, reason: 'A troca é pedida depois que o pedido é entregue.' };
  const d = deliveredDate(order) ?? now;
  const returnUntil = deadlineEnd(d, RETURN_DAYS);
  const defectUntil = deadlineEnd(d, DEFECT_DAYS);
  // Defeito que só aparece com o uso conta de quando foi percebido (CDC,
  // art. 26, § 3º): passado o prazo do site, o atendimento resolve.
  if (now.getTime() > defectUntil.getTime()) {
    return {
      ok: false,
      reason: `Pelo site, defeito vale até ${DEFECT_DAYS} dias depois da entrega. Se o defeito só apareceu agora, fale com a gente pelo WhatsApp.`,
    };
  }
  return { ok: true, troca: now.getTime() <= returnUntil.getTime(), trocaAte: returnUntil, defeitoAte: defectUntil };
}

/** Motivos prontos que o cliente toca no pedido; "Outro..." pede texto. */
export const REASONS = {
  troca: ['Não coube no colchão', 'Ficou folgado', 'Quero outro tamanho', 'Quero outra cor', 'Outro motivo'],
  devolucao: [
    'Não coube no colchão',
    'Cor diferente da foto',
    'Não gostei do tecido',
    'Desisti da compra',
    'Outro motivo',
  ],
  defeito: [
    'Costura aberta ou furo',
    'Mancha ou sujeira',
    'Elástico com problema',
    'Peça errada ou faltando',
    'Outro defeito',
  ],
} as const;
type RequestKind = keyof typeof REASONS;

/** "Outro motivo" e "Outro defeito" pedem que o cliente escreva. */
export const reasonNeedsText = (reason: string) => reason.startsWith('Outro');

/**
 * Confere motivo e texto do pedido. Devolve o erro para o cliente, ou o
 * texto final gravado na troca ("Não coube no colchão: era king, quero queen").
 */
export function buildFinalReason(
  kind: RequestKind,
  reason: string | undefined,
  text: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const t = text.trim();
  if (!reason) return { ok: false, error: 'Escolha o motivo.' };
  if (!(REASONS[kind] as readonly string[]).includes(reason)) return { ok: false, error: 'Motivo inválido.' };
  if (reasonNeedsText(reason) && t.length < 10) {
    return {
      ok: false,
      error: kind === 'defeito' ? 'Conte qual é o defeito.' : 'Conte em poucas palavras o que aconteceu.',
    };
  }
  if (reasonNeedsText(reason)) return { ok: true, reason: t };
  return { ok: true, reason: t ? `${reason}: ${t}` : reason };
}

/**
 * Por onde as peças voltam: do mesmo jeito que o pedido chegou (Correios ou
 * Uber), ou o cliente entrega na loja. Retirada na loja volta na loja.
 */
export type ReturnMethod = 'correios' | 'uber' | 'loja';

interface WithDelivery {
  delivery?: { carrier?: string | null } | null;
  selectedShipping?: { carrier?: string };
}

export function defaultReturnMethod(order: WithDelivery): ReturnMethod {
  const carrier = order.delivery?.carrier ?? order.selectedShipping?.carrier;
  if (carrier === 'uber_direct') return 'uber';
  return carrier === 'pickup' ? 'loja' : 'correios';
}

/** Opções que o cliente vê no pedido: o jeito da entrega e a loja. */
export function returnMethodOptions(order: WithDelivery): ReturnMethod[] {
  const defaultMethod = defaultReturnMethod(order);
  return defaultMethod === 'loja' ? ['loja'] : [defaultMethod, 'loja'];
}
