/**
 * src/lib/orders/timelineInterna.ts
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
import { eventoParaPedido } from '@/lib/orders/customerTimeline';

export interface EventoTimeline {
  status: string;
  at: string;
  note?: string;
}

const mesmo = (a: EventoTimeline | null, b: EventoTimeline) =>
  !!a && a.status === b.status && a.at === b.at && (a.note ?? '') === (b.note ?? '');

/**
 * Para cada evento: o que vai no pedido e o que vai só para a equipe.
 * Evento sem nada a esconder vai inteiro no pedido e não se repete.
 */
export function separarTimeline<E extends EventoTimeline>(eventos: E[]): { pedido: EventoTimeline[]; interno: E[] } {
  const pedido: EventoTimeline[] = [];
  const interno: E[] = [];
  for (const e of eventos) {
    const pub = eventoParaPedido(e);
    if (pub) pedido.push(pub);
    if (!mesmo(pub, e)) interno.push(e);
  }
  return { pedido, interno };
}

/**
 * Histórico completo para o painel: os eventos da equipe tomam o lugar da
 * versão resumida que está no pedido. Ordem pela data do evento.
 */
export function juntarTimeline<E extends EventoTimeline>(pedido: E[] | undefined, interno: E[] | undefined): E[] {
  const resumos = new Map<string, number>();
  const chave = (e: EventoTimeline) => `${e.status}\u0000${e.at}\u0000${e.note ?? ''}`;
  for (const i of interno ?? []) {
    const pub = eventoParaPedido(i);
    if (pub) resumos.set(chave(pub), (resumos.get(chave(pub)) ?? 0) + 1);
  }
  const out: E[] = [];
  for (const e of pedido ?? []) {
    const k = chave(e);
    const n = resumos.get(k) ?? 0;
    if (n > 0) {
      resumos.set(k, n - 1);
      continue;
    }
    out.push(e);
  }
  out.push(...(interno ?? []));
  return out
    .map((e, i) => [e, i] as const)
    .sort(([a, i], [b, j]) => (a.at < b.at ? -1 : a.at > b.at ? 1 : i - j))
    .map(([e]) => e);
}
