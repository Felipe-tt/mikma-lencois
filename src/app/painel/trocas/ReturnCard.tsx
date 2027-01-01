'use client';
import Link from 'next/link';

import { ReturnPhotos } from '@/components/order/ReturnPhotos';
import { UberPickupCard, StoreCard, type UberPickupView } from '@/components/panel/PickupCards';
import { RefundCard, type RefundView } from '@/components/panel/RefundCard';
import { METHOD_NAME } from '@/components/panel/RegisterReturnModal';
import { RejectionForm } from '@/components/panel/RejectionForm';
import { ReverseLogisticsCard, type ReverseLogisticsView } from '@/components/panel/ReverseLogisticsCard';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconCheck, IconX, IconBox } from '@/components/ui/Icon';
import { useReplacementOrder } from '@/lib/hooks/useReplacementOrder';
import type { ReplacementState } from '@/lib/returns/replacementState';
import { isClosedReturn } from '@/lib/returns/returnStatus';
import { formatDateTime } from '@/lib/utils/format';
import type { ReturnRequest, ReturnStatus } from '@/types';

import { ReplacementCard } from './ReplacementCard';

// Cartão de uma troca ou devolução no painel, com as ações de cada etapa.

export const STATUS_LABEL: Record<ReturnStatus, string> = {
  solicitada: 'Nova, falta responder',
  aprovada: 'Aprovada',
  recusada: 'Recusada',
  concluida: 'Concluída',
};
/** Troca concluída: o que falta para a peça nova sair. */
function exchangeDone(r: Extras, replacement?: ReplacementState): string {
  if (r.novos?.length && !r.reenvioOrderId) {
    return 'Peças conferidas, mas o pedido da peça nova ainda não existe. Crie aqui embaixo.';
  }
  if (replacement === 'aguardando') return 'Peças conferidas. Só falta o cliente pagar para você enviar a peça nova.';
  if (replacement === 'venceu') {
    return 'O cliente não pagou a peça nova a tempo. Se ele ainda quiser, crie o pedido de novo aqui embaixo.';
  }
  if (replacement === 'cancelado') {
    return 'A peça nova foi cancelada. Se ainda falta devolver o valor ou combinar outra peça, abra o pedido dela aqui embaixo.';
  }
  if (replacement === 'pago') return 'Concluída. Já pode enviar a peça nova: abra o pedido dela aqui embaixo.';
  return 'Concluída. Não precisa fazer mais nada.';
}

/**
 * O que fazer agora, em uma frase, para cada situação: antes o cartão
 * mostrava só o selo e os botões, e quem não conhece o fluxo não sabia se
 * era a vez da loja ou do cliente.
 */
function nextStep(r: ReturnRequest & Extras, replacement?: ReplacementState): string {
  const action = r.type === 'troca' ? 'trocar' : 'devolver';
  if (r.status === 'solicitada') return `O cliente quer ${action}. Leia o motivo e toque em Aprovar ou Recusar.`;
  if (r.status === 'aprovada') {
    if (r.devolverPor === 'loja' && !r.recebidaEm) {
      return 'Esperando o cliente trazer as peças na loja. Quando chegarem, toque em "Recebi as peças na loja".';
    }
    if (r.recebidaEm) return 'As peças chegaram. Confira se estão boas e conclua aqui embaixo.';
    return 'Esperando as peças voltarem. Quando chegarem, confira e conclua aqui embaixo.';
  }
  if (isClosedReturn(r)) return 'Encerrada sem as peças voltarem. Não precisa fazer mais nada.';
  if (r.status === 'recusada') {
    return r.avisos?.recusada
      ? 'Você recusou. O cliente já foi avisado, não precisa fazer mais nada.'
      : 'Você recusou. O e-mail para o cliente ainda não saiu: o site tenta de novo sozinho.';
  }
  if (r.type === 'devolucao') return 'Concluída. Confira abaixo se o dinheiro já voltou para o cliente.';
  return exchangeDone(r, replacement);
}
const STATUS_BADGE: Record<ReturnStatus, string> = {
  solicitada: 'bg-amber-50 text-amber-700 border-amber-200',
  aprovada: 'bg-blue-50 text-blue-700 border-blue-200',
  recusada: 'bg-red-50 text-red-700 border-red-200',
  concluida: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export interface Extras {
  devolverPor?: 'correios' | 'uber' | 'loja';
  reversa?: ReverseLogisticsView;
  coletaUber?: UberPickupView;
  recebidaEm?: string;
  avisos?: { recusada?: string };
  estorno?: RefundView;
  novos?: Array<{
    productName: string;
    quantity: number;
    variant: { size: string; colorName?: string; color?: string };
  }>;
  saldoCents?: number;
  freteCents?: number;
  reenvioOrderId?: string;
}
export const extras = (r: ReturnRequest) => r as ReturnRequest & Extras;
const RETURN_METHOD: Record<string, string> = {
  correios: 'volta pelos Correios',
  uber: 'Uber busca no cliente',
  loja: 'cliente entrega na loja',
};

/** Antes de a devolução começar (sem código, sem corrida, sem recebimento), o caminho ainda pode mudar. */
const canChangeMethod = (r: ReturnRequest) =>
  (r.status === 'solicitada' || r.status === 'aprovada') &&
  !extras(r).reversa &&
  !extras(r).coletaUber &&
  !extras(r).recebidaEm;

export function ReturnCard({
  r,
  busy,
  rejecting,
  onApprove,
  onStartReject,
  onCancelReject,
  onReject,
  onChangeMethod,
  onReceive,
  onConclude,
  onClose,
  onCreateReplacement,
}: {
  r: ReturnRequest;
  busy: boolean;
  rejecting: boolean;
  onApprove: () => void;
  onStartReject: () => void;
  onCancelReject: () => void;
  onReject: (reason: string) => void;
  onChangeMethod: (v: 'correios' | 'uber' | 'loja') => void;
  onReceive: () => void;
  onConclude: (restock: boolean) => void;
  onClose: () => void;
  onCreateReplacement: () => void;
}) {
  const replacement = useReplacementOrder(extras(r).reenvioOrderId);
  return (
    <div className="border border-mist bg-paper rounded-xl p-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`border rounded-full px-2.5 py-0.5 text-[15px] font-semibold sm:text-[12px] ${STATUS_BADGE[r.status]}`}
            >
              {isClosedReturn(r) ? 'Encerrada' : STATUS_LABEL[r.status]}
            </span>
            <span className="text-[15px] font-bold text-ink sm:text-[14px]">
              {r.type === 'troca' ? 'Troca' : 'Devolução'}
            </span>
            {r.createdBy === 'cliente' && <span className="text-[15px] text-mid sm:text-[13px]">pedida pelo site</span>}
            {/* Enquanto dá para mudar o caminho, os botões abaixo já mostram qual é. */}
            {extras(r).devolverPor && !canChangeMethod(r) && r.status !== 'recusada' && (
              <span className="text-[15px] text-mid sm:text-[13px]">· {RETURN_METHOD[extras(r).devolverPor!]}</span>
            )}
            {r.restocked && (
              <span className="flex items-center gap-1 text-[15px] text-emerald-700 sm:text-[13px] dark:text-emerald-400">
                <IconBox size={13} /> repôs estoque
              </span>
            )}
          </div>
          <Link
            href={`/painel/pedidos/${r.orderId}`}
            className="relative mt-1 inline-block text-[15px] font-semibold text-clay after:absolute after:inset-x-0 after:-inset-y-3 after:content-[''] hover:text-clay-d sm:text-[14px]"
          >
            Pedido #{r.orderId.slice(-8).toUpperCase()}
          </Link>
          {r.customerName && <span className="text-[15px] text-mid sm:text-[14px]">, {r.customerName}</span>}
        </div>
        <span className="shrink-0 text-[15px] text-mid sm:text-[13px]">{formatDateTime(r.createdAt)}</span>
      </div>

      <p className="mb-3 text-[15px] leading-snug font-semibold text-ink">{nextStep(extras(r), replacement?.state)}</p>
      <p className="mb-2 text-[15px] leading-snug text-ink">
        <span className="text-mid">O cliente disse:</span> {r.reason}
      </p>
      {(r as { fotos?: string[] }).fotos?.length ? (
        <div className="mb-3">
          <ReturnPhotos paths={(r as { fotos?: string[] }).fotos} size={72} />
        </div>
      ) : null}

      <ul className="mb-3 text-[15px] text-mid sm:text-[14px]">
        {r.items.map((it, i) => (
          <li key={i}>
            {it.quantity}× {it.productName}, {it.variant.size} · {it.variant.fabric}
            {it.variant.colorName ? ` · ${it.variant.colorName}` : ''}
          </li>
        ))}
      </ul>

      {r.status === 'solicitada' && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={onApprove}
            disabled={busy}
            aria-busy={busy || undefined}
            className="flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 py-2 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.97] disabled:opacity-50"
          >
            <BusyLabel
              busy={busy && !rejecting}
              idle={
                <>
                  <IconCheck size={16} /> Aprovar
                </>
              }
              busyText="Aprovando…"
              spinner="none"
            />
          </button>
          <button
            id={`recusar-${r.id}`}
            onClick={onStartReject}
            disabled={busy || rejecting}
            className="border flex min-h-12 items-center gap-2 rounded-full border-mist-d px-5 py-2 text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50"
          >
            <IconX size={16} /> Recusar
          </button>
        </div>
      )}
      {r.status === 'solicitada' && rejecting && (
        <RejectionForm
          defeito={!!(r as { defeito?: boolean }).defeito}
          busy={busy}
          onCancel={onCancelReject}
          onConfirm={onReject}
        />
      )}
      {r.status === 'recusada' && (r as { motivoRecusa?: string }).motivoRecusa && (
        <p className="mt-1 text-[15px] text-mid sm:text-[14px]">
          <span className="font-semibold text-ink">{isClosedReturn(r) ? 'Motivo:' : 'Motivo da recusa:'}</span>{' '}
          {(r as { motivoRecusa?: string }).motivoRecusa}
        </p>
      )}

      {canChangeMethod(r) && (
        <div role="radiogroup" aria-label="Como as peças voltam" className="mb-3 flex flex-wrap items-center gap-2">
          <span className="w-full text-[15px] font-semibold text-ink sm:text-[14px]">
            Como as peças voltam para a loja:
          </span>
          {(['correios', 'uber', 'loja'] as const).map(v => {
            const currentSnap = (extras(r).devolverPor ?? 'correios') === v;
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={currentSnap}
                disabled={busy}
                onClick={() => {
                  if (!currentSnap) onChangeMethod(v);
                }}
                className={`border min-h-12 rounded-full px-4 text-[15px] transition-colors sm:text-[14px] ${currentSnap ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist-d text-ink hover:border-ink'}`}
              >
                {METHOD_NAME[v]}
              </button>
            );
          })}
        </div>
      )}

      {(r.status === 'aprovada' || extras(r).reversa || extras(r).coletaUber) && (
        <div className="-mt-1 mb-3">
          {extras(r).devolverPor === 'uber' ? (
            <UberPickupCard returnId={r.id} coleta={extras(r).coletaUber} saving={busy} />
          ) : extras(r).devolverPor === 'loja' ? (
            (r.status === 'aprovada' || extras(r).recebidaEm) && (
              <StoreCard recebidaEm={extras(r).recebidaEm} onReceber={onReceive} busy={busy} />
            )
          ) : (
            <ReverseLogisticsCard returnId={r.id} reversa={extras(r).reversa} saving={busy} />
          )}
        </div>
      )}

      {extras(r).novos?.length ? (
        <ReplacementCard r={extras(r)} replacement={replacement} busy={busy} onCreate={onCreateReplacement} />
      ) : null}

      {r.status === 'concluida' && (r.type === 'devolucao' || (extras(r).saldoCents ?? 0) < 0) && (
        <RefundCard
          returnId={r.id}
          orderId={r.orderId}
          items={r.items}
          estorno={extras(r).estorno}
          diferencaCents={r.type === 'troca' ? -(extras(r).saldoCents ?? 0) : undefined}
        />
      )}

      {r.status === 'aprovada' && r.type === 'devolucao' && (
        <p className="mb-2 text-[15px] leading-snug text-mid sm:text-[14px]">
          Só conclua depois de conferir as peças: ao concluir, o dinheiro volta para o cliente.
        </p>
      )}
      {r.status === 'aprovada' && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onConclude(true)}
            disabled={busy}
            aria-busy={busy || undefined}
            className="flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 py-2 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.97] disabled:opacity-50"
          >
            <BusyLabel
              busy={busy}
              idle={
                <>
                  <IconBox size={16} /> Concluir e repor estoque
                </>
              }
              busyText="Concluindo…"
              spinner="none"
            />
          </button>
          <button
            onClick={() => onConclude(false)}
            disabled={busy}
            className="border min-h-12 rounded-full border-mist-d px-5 py-2 text-left text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50"
          >
            Concluir sem repor (item com defeito)
          </button>
          {/* Com as peças na loja ou a corrida chamada, o caminho é outro. */}
          {!extras(r).recebidaEm &&
            !extras(r).coletaUber &&
            !extras(r).reversa?.postadoEm &&
            !extras(r).reversa?.entregueEm && (
              <button
                onClick={onClose}
                disabled={busy}
                className="min-h-12 px-2 text-left text-[15px] font-semibold text-mid underline underline-offset-2 transition-colors hover:text-ink disabled:opacity-50"
              >
                As peças não vão voltar
              </button>
            )}
        </div>
      )}
    </div>
  );
}
