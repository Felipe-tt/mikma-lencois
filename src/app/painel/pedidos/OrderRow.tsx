'use client';
import Link from 'next/link';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconChevronRight } from '@/components/ui/Icon';
import { isPickup, isReadyForPickup, statusLabel } from '@/lib/orders/pickupSteps';
import { dayBr, formatCurrency, formatWhen } from '@/lib/utils/format';
import type { Order } from '@/types';

import { packageReturning } from './confirmDispatch';

// Linha da lista de pedidos do painel, com o próximo passo de cada um.

export const STATUS_LABEL: Record<string, string> = {
  pending_payment: 'Esperando pagamento',
  payment_expired: 'PIX venceu sem pagar',
  paid: 'Pago, falta separar',
  preparing: 'Separando',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

const BADGE: Record<string, string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled bg-warm',
};

function paymentLabel(order: Order) {
  const method = order.payment?.method;
  if (method === 'card') {
    const n = order.payment?.installments ?? 1;
    return n > 1 ? `Cartão ${n}x` : 'Cartão à vista';
  }
  return 'PIX';
}

function carrierLabel(carrier?: string | null) {
  if (!carrier) return '';
  if (carrier === 'pickup') return 'Retirada';
  if (carrier.startsWith('correios_pac')) return 'Correios PAC';
  if (carrier.startsWith('correios_sedex')) return 'Correios SEDEX';
  if (carrier.startsWith('jadlog')) return 'Jadlog';
  if (carrier === 'uber_direct') return 'Uber Direct';
  if (carrier === 'manual') return 'Entrega própria';
  return carrier.replace(/_/g, ' ');
}

/** Frase do próximo passo de um pedido sendo separado. */
function preparingText(order: Order, correios: boolean): string {
  if (correios) return 'Falta gerar a etiqueta dos Correios.';
  if (isReadyForPickup(order)) return 'Quando o cliente buscar, toque em Cliente retirou.';
  if (isPickup(order)) return 'Embalou? Avise o cliente que já pode buscar.';
  if (packageReturning(order)) {
    return 'O pacote está voltando para a loja. Espere chegar antes de chamar outro motoboy.';
  }
  if (order.delivery?.carrier === 'uber_direct') return 'Embalou? Chame o motoboy.';
  return 'Quando postar, informe o código de rastreio.';
}

function preparingLink(hasLabel: boolean, correios: boolean): string {
  if (hasLabel) return 'Ver pedido';
  return correios ? 'Gerar etiqueta' : 'Informar rastreio';
}

function dispatchLabel(order: Order): string {
  if (isReadyForPickup(order)) return 'Cliente retirou';
  return isPickup(order) ? 'Avisar que está pronto' : 'Chamar motoboy';
}

/** CTA do pedido sendo separado: etiqueta, motoboy, retirada ou rastreio. */
function PreparingCta({
  order,
  dispatching,
  onDispatch,
  onPickupReady,
}: {
  order: Order;
  dispatching: boolean;
  onDispatch: () => void;
  onPickupReady: () => void;
}) {
  const correios = order.delivery?.carrier === 'correios_pac' || order.delivery?.carrier === 'correios_sedex';
  const label = (order.delivery as { prePostagem?: { codigoObjeto: string; coleta: boolean } } | undefined)
    ?.prePostagem;
  return (
    <div className="border mt-3 flex flex-col gap-2.5 rounded-xl border-ink/10 bg-ink/5 p-3 sm:flex-row sm:items-center">
      <div className="flex-1">
        <p className="text-[15px] font-semibold text-ink sm:text-[14px]">Próximo passo</p>
        <p className="text-[15px] text-mid sm:text-[14px]">
          {label ? (
            <>
              Etiqueta <span className="font-mono">{label.codigoObjeto}</span>.{' '}
              {label.coleta
                ? 'Quando os Correios coletarem, o pedido muda sozinho.'
                : 'Quando postar na agência, o pedido muda sozinho.'}
            </>
          ) : (
            preparingText(order, correios)
          )}
        </p>
      </div>
      {order.delivery?.carrier === 'uber_direct' || order.delivery?.carrier === 'pickup' ? (
        <button
          onClick={isPickup(order) && !isReadyForPickup(order) ? onPickupReady : onDispatch}
          disabled={dispatching}
          aria-busy={dispatching || undefined}
          className="min-h-12 shrink-0 rounded-full bg-ink px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50"
        >
          <BusyLabel busy={dispatching} idle={dispatchLabel(order)} busyText="Enviando…" spinner="none" />
        </button>
      ) : (
        <Link
          href={`/painel/pedidos/${order.id}`}
          className="flex min-h-12 shrink-0 items-center justify-center rounded-full bg-ink px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-ink/80 active:scale-[0.97]"
        >
          {preparingLink(!!label, correios)}
        </Link>
      )}
    </div>
  );
}

export function OrderRow({
  order,
  sai,
  customerName,
  updating,
  dispatching,
  onPrepare,
  onDispatch,
  onPickupReady,
  rowRef,
}: {
  order: Order;
  sai: boolean;
  customerName: string | undefined;
  updating: boolean;
  dispatching: boolean;
  onPrepare: () => void;
  onDispatch: () => void;
  onPickupReady: () => void;
  rowRef: ((el: HTMLDivElement | null) => void) | undefined;
}) {
  const name = (order as Order & { customerName?: string }).customerName || customerName;
  return (
    // Linha inteira clicável (link "esticado" por cima); botões de ação
    // ficam acima dele com z-index. Saindo: fora do toque e do leitor.
    <div
      inert={sai || undefined}
      aria-hidden={sai || undefined}
      ref={rowRef}
      className="bg-white relative px-5 py-4 transition-colors hover:bg-paper active:bg-warm dark:bg-warm [&_button]:relative [&_button]:z-[1]"
    >
      {/* Linha principal */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {/* Cliente + valor (valor fixo no canto, fora da linha que quebra) */}
          <div className="flex items-start gap-3">
            {name ? <p className="min-w-0 text-[16px] font-semibold break-words text-ink">{name}</p> : null}
            <span className="tabular-nums ml-auto shrink-0 text-[16px] font-bold text-ink">
              {formatCurrency(order.totalCents)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${BADGE[order.status] ?? 'badge'}`}>
              {statusLabel(STATUS_LABEL, order) ?? order.status}
            </span>
            {order.cancelRequest && order.status !== 'cancelled' && (
              <span className="badge-cancelled">Quer desistir</span>
            )}
            <span className="rounded-md bg-warm px-1.5 py-0.5 font-mono text-sm text-faint sm:text-[12px]">
              #{order.id.slice(-8).toUpperCase()}
            </span>
          </div>
          {/* Detalhes */}
          {/* Uma frase só, separada por pontos: em três "colunas" soltas
              a data, o pagamento e a cidade se misturavam ao quebrar a linha. */}
          <p className="text-[15px] text-mid sm:text-[14px]">
            {[
              formatWhen(order.createdAt),
              paymentLabel(order),
              carrierLabel(order.delivery?.carrier),
              order.address?.city ? `${order.address.city}, ${order.address.state}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {/* Itens */}
          {order.items?.length > 0 && (
            <p className="text-[15px] text-ink/80 sm:text-[14px]">
              {order.items.map(i => `${i.quantity}x ${i.productName ?? i.productId}`).join(' · ')}
            </p>
          )}
        </div>

        <Link
          href={`/painel/pedidos/${order.id}`}
          aria-label={`Ver pedido #${order.id.slice(-8).toUpperCase()}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-full text-faint transition-colors after:absolute after:inset-0 after:content-[''] hover:bg-warm hover:text-ink"
        >
          <IconChevronRight strokeWidth={2} />
        </Link>
      </div>

      {/* CTA pago: texto em cima, botão largo embaixo (no celular não espreme). */}
      {['paid', 'preparing'].includes(order.status) && order.cancelRequest && (
        <p className="border mt-3 rounded-xl border-red-200 bg-red-50 p-3 text-[15px] text-red-800 sm:text-[14px]">
          <strong>O cliente quer desistir.</strong> Não separe nem envie: abra o pedido para cancelar e devolver o
          dinheiro.
        </p>
      )}
      {order.status === 'paid' && !order.cancelRequest && (
        <div className="border mt-3 flex flex-col gap-2.5 rounded-xl border-clay-l/20 bg-clay-l/5 p-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-[15px] text-ink sm:text-[14px]">
            <strong>Próximo passo:</strong> pegue as peças e toque no botão quando começar. O cliente recebe um e-mail
            avisando.
          </p>
          <button
            onClick={onPrepare}
            disabled={updating}
            aria-busy={updating || undefined}
            className="min-h-12 shrink-0 rounded-full bg-clay px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-clay-d active:scale-[0.97] disabled:opacity-50"
          >
            <BusyLabel busy={updating} idle="Comecei a separar" busyText="Atualizando…" spinner="none" />
          </button>
        </div>
      )}

      {/* CTA separando */}
      {order.status === 'preparing' && !order.cancelRequest && (
        <PreparingCta order={order} dispatching={dispatching} onDispatch={onDispatch} onPickupReady={onPickupReady} />
      )}
    </div>
  );
}

/** Pedidos pagos hoje (horário de Brasília), sem repetir nem contar cancelado. */
export function paidTodayCount(list: Order[]): number {
  return list.filter((o, i, all) => {
    if (all.findIndex(x => x.id === o.id) !== i) return false;
    const d = o.payment?.paidAt as unknown;
    if (!d || o.status === 'cancelled') return false;
    const date =
      typeof d === 'object' && 'seconds' in (d as object)
        ? new Date((d as { seconds: number }).seconds * 1000)
        : new Date(d as string);
    return !Number.isNaN(date.getTime()) && dayBr(date) === dayBr(new Date());
  }).length;
}
