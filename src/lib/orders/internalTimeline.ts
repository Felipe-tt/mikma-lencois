/**
 * src/lib/orders/internalTimeline.ts
 * Histórico do pedido dividido entre o que o cliente pode ler e o que é da
 * equipe.
 *
 * O cliente lê orders/{id} direto do banco, com a timeline inteira. Notas de
 * operação (custo da Uber, quem estornou, txId, nome da equipe) ficam em
 * orders/{id}/interno/custos, campo timeline; no pedido vai só a versão do
 * evento que o cliente já veria (eventoParaPedido). O painel junta os dois.
 * Pedido antigo tem tudo no próprio pedido e continua aparecendo igual.
 *
 * Sem acesso ao banco: serve ao servidor e ao painel.
 */
import { entryForOrder } from '@/lib/orders/customerTimeline';

export interface TimelineEvent {
  status: string;
  at: string;
  note?: string;
}

const same = (a: TimelineEvent | null, b: TimelineEvent) =>
  !!a && a.status === b.status && a.at === b.at && (a.note ?? '') === (b.note ?? '');

/**
 * Para cada evento: o que vai no pedido e o que vai só para a equipe.
 * Evento sem nada a esconder vai inteiro no pedido e não se repete.
 */
export function splitTimeline<E extends TimelineEvent>(entries: E[]): { pedido: TimelineEvent[]; interno: E[] } {
  const order: TimelineEvent[] = [];
  const internal: E[] = [];
  for (const e of entries) {
    const pub = entryForOrder(e);
    if (pub) order.push(pub);
    if (!same(pub, e)) internal.push(e);
  }
  return { pedido: order, interno: internal };
}

/**
 * Histórico completo para o painel: os eventos da equipe tomam o lugar da
 * versão resumida que está no pedido. Ordem pela data do evento.
 */
export function mergeTimeline<E extends TimelineEvent>(order: E[] | undefined, internal: E[] | undefined): E[] {
  const summaries = new Map<string, number>();
  const key = (e: TimelineEvent) => `${e.status}\u0000${e.at}\u0000${e.note ?? ''}`;
  for (const i of internal ?? []) {
    const pub = entryForOrder(i);
    if (pub) summaries.set(key(pub), (summaries.get(key(pub)) ?? 0) + 1);
  }
  const out: E[] = [];
  for (const e of order ?? []) {
    const k = key(e);
    const n = summaries.get(k) ?? 0;
    if (n > 0) {
      summaries.set(k, n - 1);
      continue;
    }
    out.push(e);
  }
  out.push(...(internal ?? []));
  return out
    .map((e, i) => [e, i] as const)
    .sort(([a, i], [b, j]) => {
      if (a.at === b.at) return i - j;
      return a.at < b.at ? -1 : 1;
    })
    .map(([e]) => e);
}
