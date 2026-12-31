/**
 * Etapas da troca ou devolução que o cliente vê na página da troca. Pura,
 * sem Firestore: recebe a troca como está no banco.
 */
export type StepId = 'solicitada' | 'aprovada' | 'postada' | 'chegou' | 'concluida';
export type ReturnMethod = 'correios' | 'uber' | 'loja';

export interface UberPickup {
  deliveryId: string;
  trackingUrl?: string;
  createdAt: string;
  coletadoEm?: string;
  entregueEm?: string;
}

interface ReturnForSteps {
  status: 'solicitada' | 'aprovada' | 'recusada' | 'concluida';
  createdAt: string;
  /** Timestamp do Firestore: a tela tratava como texto e quebrava na troca concluída. */
  updatedAt?: unknown;
  /** Sem o campo (trocas antigas): Correios. */
  devolverPor?: ReturnMethod;
  reversa?: { codigoObjeto: string; validade: string; createdAt?: string; postadoEm?: string; entregueEm?: string };
  coletaUber?: UberPickup;
  /** Loja: quando a equipe marcou que recebeu as peças no balcão. */
  recebidaEm?: string;
}

interface Step {
  id: StepId;
  label: string;
  feita: boolean;
  quando?: unknown;
}

export function returnSteps(t: ReturnForSteps): { etapas: Step[]; atual: StepId | 'recusada' } {
  const method = t.devolverPor ?? 'correios';
  const r = t.reversa;
  const u = t.coletaUber;
  const completed = t.status === 'concluida';
  let arrivedAt = r?.entregueEm;
  if (method === 'uber') arrivedAt = u?.entregueEm;
  else if (method === 'loja') arrivedAt = t.recebidaEm;
  const leftAt = method === 'uber' ? u?.coletadoEm : r?.postadoEm;
  const arrived = completed || !!arrivedAt;
  const posted = arrived || !!leftAt;
  const approved = posted || t.status === 'aprovada';
  const steps: Step[] = [
    { id: 'solicitada', label: 'Pedido enviado', feita: true, quando: t.createdAt },
    { id: 'aprovada', label: 'Aprovada', feita: approved, quando: method === 'uber' ? undefined : r?.createdAt },
    ...(method === 'loja'
      ? []
      : [
          {
            id: 'postada' as const,
            label: method === 'uber' ? 'Coletada' : 'Postada nos Correios',
            feita: posted,
            quando: leftAt,
          },
        ]),
    {
      id: 'chegou',
      label: method === 'loja' ? 'Entregue na loja' : 'Chegou na loja',
      feita: arrived,
      quando: arrivedAt,
    },
    { id: 'concluida', label: 'Concluída', feita: completed, quando: completed ? t.updatedAt : undefined },
  ];
  if (t.status === 'recusada') return { etapas: steps.slice(0, 1), atual: 'recusada' };
  const current = [...steps].reverse().find(e => e.feita)!.id;
  return { etapas: steps, atual: current };
}

/** Dias inteiros até o fim do prazo de postagem (0 = hoje é o último dia; negativo = venceu). */
export function daysToPost(expiresAt: string, now = new Date()): number {
  const end = new Date(`${expiresAt.slice(0, 10)}T23:59:59-03:00`).getTime();
  return Math.floor((end - now.getTime()) / 86_400_000);
}
