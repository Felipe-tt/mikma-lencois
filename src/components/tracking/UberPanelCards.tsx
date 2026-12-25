'use client';

import { useId, useState } from 'react';

import { parseBRL } from '@/lib/shared/parseBRL';
import { uberSpentCents } from '@/lib/shipping/uberCost';
import { UBER_REFUND_REASONS, type UberRefundReason } from '@/lib/shipping/uberRefundReasons';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

type Delivery = Order['delivery'];
type TokenUser = { getIdToken(): Promise<string> } | null | undefined;

const UBER_GREEN = '#06C167';
const when = (iso?: string) =>
  iso && !Number.isNaN(Date.parse(iso))
    ? new Date(iso)
        .toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: TIME_ZONE,
        })
        .replace(',', '')
    : null;

const box = 'border border-mist bg-paper overflow-hidden rounded-2xl';

// ── Volta do pacote ─────────────────────────────────────────────────────────

/** Etapas da corrida de volta, na ordem em que a Uber manda. */
const RETURN_STEPS = [
  { key: 'pickup_complete', label: 'Entregador pegou o pacote' },
  { key: 'dropoff', label: 'A caminho da loja' },
  { key: 'delivered', label: 'De volta na loja' },
] as const;
const RETURN_ORDER = ['pending', 'pickup', 'pickup_complete', 'dropoff', 'delivered'];

/**
 * Ninguém recebeu e a Uber criou a corrida de volta (ret_...). Mostra em que
 * pé está até o pacote chegar na loja, ou o alerta quando a volta é cancelada.
 */
export function UberReturnCard({ delivery }: { delivery: Delivery }) {
  const ret = delivery.uberReturn;
  if (!ret) return null;
  const canceled = ret.status === 'canceled';
  const done = ret.status === 'delivered';
  const at = RETURN_ORDER.indexOf(ret.status);

  const title = canceled
    ? 'Volta do pacote cancelada'
    : done
      ? 'Pacote de volta na loja'
      : 'Entrega não feita, pacote voltando';
  const sub = canceled
    ? 'A Uber cancelou a volta. Fale com o suporte da Uber para saber onde está o pacote.'
    : done
      ? `Chegou ${when(ret.deliveredAt) ?? ''}. Combine uma nova entrega com o cliente.`.replace('  ', ' ')
      : `Ninguém recebeu${when(ret.startedAt) ? ` (${when(ret.startedAt)})` : ''}. A Uber está trazendo de volta.`;

  return (
    <div className={`${box} ${canceled ? 'border-clay/50' : ''}`} role="status">
      <div className="px-5 py-4">
        <p className="text-[14px] font-bold text-ink">{title}</p>
        <p className="mt-0.5 text-[12.5px] text-mid">{sub}</p>
        {!canceled && (
          <ol className="mt-3 flex flex-col gap-2">
            {RETURN_STEPS.map(step => {
              const i = RETURN_ORDER.indexOf(step.key);
              const state = at >= i ? 'ok' : at === i - 1 ? 'now' : 'next';
              return (
                <li key={step.key} className="flex items-center gap-2.5 text-[13px]">
                  <span
                    aria-hidden="true"
                    className={`h-3 w-3 shrink-0 rounded-full border-2 ${state === 'next' ? 'border-mist' : ''}`}
                    style={
                      state === 'next'
                        ? undefined
                        : { borderColor: UBER_GREEN, background: state === 'ok' ? UBER_GREEN : 'transparent' }
                    }
                  />
                  <span className={state === 'next' ? 'text-faint' : 'text-ink'}>
                    {step.label}
                    <span className="sr-only">{state === 'ok' ? ' (feito)' : state === 'now' ? ' (agora)' : ''}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {ret.trackingUrl && !done && (
        <a
          href={ret.trackingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="border-mist flex items-center justify-center gap-1.5 border-t px-5 py-3 text-[12.5px] font-semibold text-ink transition-colors hover:bg-warm"
        >
          Abrir a volta no site da Uber
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
          >
            <path d="M7 17L17 7M8 7h9v9" />
          </svg>
        </a>
      )}
    </div>
  );
}

// ── Custo final ─────────────────────────────────────────────────────────────

/**
 * Depois da entrega (ou da volta), o que a Uber cobrou de verdade contra o
 * frete pago pelo cliente. Só aparece quando a Uber já informou o valor final.
 */
export function UberCostCard({ delivery }: { delivery: Delivery }) {
  const ret = delivery.uberReturn;
  const hasFinal = typeof delivery.uberFinalFeeCents === 'number';
  const hasReturn = typeof ret?.feeCents === 'number';
  if (!hasFinal && !hasReturn) return null;

  const paid = Math.max(0, delivery.priceCents ?? 0);
  const spent = uberSpentCents(delivery);
  const result = paid - spent;
  const redispatched = !!ret && !!delivery.uberDirectDeliveryId && delivery.uberDirectDeliveryId !== ret.fromDeliveryId;

  const rows: Array<[string, number]> = [['Frete pago pelo cliente', paid]];
  if (ret) {
    rows.push(['Ida que voltou', ret.fromFeeCents ?? ret.fromShippingCostCents ?? 0]);
    if (hasReturn) rows.push(['Volta do pacote', ret.feeCents!]);
  }
  if (!ret || redispatched) {
    if (typeof delivery.shippingCostCents === 'number') rows.push(['Cotado no despacho', delivery.shippingCostCents]);
    if (hasFinal) rows.push([ret ? 'Nova entrega, cobrado' : 'Uber cobrou na entrega', delivery.uberFinalFeeCents!]);
  }

  return (
    <div className={box}>
      <div className="px-5 py-4">
        <p className="text-[14px] font-bold text-ink">Custo da entrega</p>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px]">
          {rows.map(([label, v]) => (
            <div key={label} className="contents">
              <dt className="text-mid">{label}</dt>
              <dd className="tabular-nums text-right whitespace-nowrap text-ink">{formatCurrency(v)}</dd>
            </div>
          ))}
          <dt className="border-mist mt-1 border-t pt-1.5 font-bold text-ink">Resultado do frete</dt>
          <dd
            className={`tabular-nums border-mist mt-1 border-t pt-1.5 text-right font-bold whitespace-nowrap ${result < 0 ? 'text-clay' : 'text-ink'}`}
          >
            {result < 0 ? `− ${formatCurrency(-result)}` : formatCurrency(result)}
          </dd>
        </dl>
        <p className="mt-2 text-[11.5px] text-faint">
          A diferença já entrou no caixa de frete, que liga e desliga o frete grátis sozinho.
        </p>
      </div>
    </div>
  );
}

// ── Pedido de reembolso ─────────────────────────────────────────────────────

/**
 * Formulário para pedir à Uber o reembolso de uma corrida do pedido, com o
 * histórico do que já foi pedido. A Uber só aceita pela API com acordo
 * fechado; sem ele, a resposta explica que é preciso pedir no painel dela.
 */
export function UberRefundRequest({
  orderId,
  delivery,
  items,
  totalCents,
  user,
}: {
  orderId: string;
  delivery: Delivery;
  items: Array<{ productName: string; quantity: number }>;
  totalCents: number;
  user: TokenUser;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<UberRefundReason | ''>('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [rideId, setRideId] = useState('');
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<{ ok: boolean; message: string } | null>(null);

  const rides = [
    delivery.uberDirectDeliveryId
      ? { id: delivery.uberDirectDeliveryId, label: delivery.uberReturn ? 'Nova entrega' : 'Entrega' }
      : null,
    delivery.uberReturn?.fromDeliveryId
      ? { id: delivery.uberReturn.fromDeliveryId, label: 'Entrega que voltou' }
      : null,
    ...(delivery.uberCanceledRides ?? [])
      .slice(-3)
      .reverse()
      .map(r => ({ id: r.id, label: `Corrida cancelada${when(r.at) ? `, ${when(r.at)}` : ''}` })),
  ].filter((r): r is { id: string; label: string } => !!r);
  // Sempre manda a corrida escolhida (a primeira da lista quando ninguém mudou).
  const chosenRide = rides.some(r => r.id === rideId) ? rideId : (rides[0]?.id ?? '');
  const history = delivery.uberRefundRequests ?? [];
  if (!rides.length && !history.length) return null;

  const reais = parseBRL(amount);
  const cents = reais > 0 ? Math.round(reais * 100) : null;
  const amountError =
    amount && cents === null
      ? 'Valor inválido'
      : cents !== null && totalCents > 0 && cents > totalCents
        ? 'Passa do total do pedido'
        : null;
  const canSend = !!reason && cents !== null && !amountError && !sending && !!user;

  async function send() {
    if (!canSend || !user) return;
    setSending(true);
    setReply(null);
    try {
      const res = await fetch(`/api/painel/pedidos/${encodeURIComponent(orderId)}/uber-reembolso`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({
          reason,
          amountCents: cents,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(picked.length ? { items: picked } : {}),
          ...(chosenRide ? { deliveryId: chosenRide } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      setReply({
        ok: res.ok && !!data.ok,
        message: data.message ?? data.error ?? 'Não foi possível enviar agora. Tente de novo.',
      });
      if (res.ok && data.ok) {
        setReason('');
        setAmount('');
        setNotes('');
        setPicked([]);
      }
    } catch {
      setReply({ ok: false, message: 'Sem conexão. Tente de novo.' });
    } finally {
      setSending(false);
    }
  }

  const field =
    'border border-mist mt-1 block w-full rounded-lg bg-paper px-3 py-2 text-[14px] text-ink focus:border-ink focus:outline-none';
  const label = 'mt-3 block text-[12.5px] font-semibold text-mid';
  const names = [...new Set(items.map(i => i.productName))];

  return (
    <div className={box}>
      <div className="px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[14px] font-bold text-ink">Reembolso da Uber</p>
          {rides.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setOpen(o => !o);
                setReply(null);
              }}
              aria-expanded={open}
              aria-controls={`${uid}-form`}
              className="text-[12.5px] font-semibold text-mid transition-colors hover:text-ink"
            >
              {open ? 'Fechar' : 'Pedir reembolso'}
            </button>
          )}
        </div>

        {open && (
          <form
            id={`${uid}-form`}
            onSubmit={e => {
              e.preventDefault();
              void send();
            }}
            noValidate
          >
            {rides.length > 1 && (
              <label className={label}>
                Corrida
                <select className={field} value={chosenRide} onChange={e => setRideId(e.target.value)}>
                  {rides.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={label}>
              Motivo
              <select
                className={field}
                value={reason}
                onChange={e => setReason(e.target.value as UberRefundReason)}
                required
              >
                <option value="" disabled>
                  Escolha o motivo
                </option>
                {(Object.entries(UBER_REFUND_REASONS) as Array<[UberRefundReason, string]>).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Valor (R$)
              <input
                className={field}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0,00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                aria-invalid={!!amountError}
                aria-describedby={amountError ? `${uid}-amount` : undefined}
              />
              {amountError && (
                <span id={`${uid}-amount`} className="mt-1 block text-[12px] font-normal text-clay">
                  {amountError}
                </span>
              )}
            </label>
            {names.length > 0 && (
              <fieldset className="mt-3">
                <legend className="text-[12.5px] font-semibold text-mid">Peças afetadas (opcional)</legend>
                <div className="mt-1 flex flex-col gap-1">
                  {names.map(n => (
                    <label key={n} className="flex items-center gap-2 text-[13px] text-ink">
                      <input
                        type="checkbox"
                        checked={picked.includes(n)}
                        onChange={e => setPicked(p => (e.target.checked ? [...p, n] : p.filter(x => x !== n)))}
                      />
                      <span className="truncate">{n}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className={label}>
              O que aconteceu
              <textarea
                className={`${field} min-h-[64px] resize-y`}
                maxLength={1000}
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={!canSend}
              className="mt-4 w-full rounded-xl bg-ink py-3 text-[13px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50"
            >
              {sending ? 'Enviando…' : 'Enviar pedido à Uber'}
            </button>
            <p className="mt-2 text-[11.5px] text-faint">
              A Uber responde por e-mail. Se a conta não tiver o acordo de reembolso pela API, aparece o aviso para
              pedir no painel da Uber Direct.
            </p>
          </form>
        )}

        {reply && (
          <p
            role="status"
            className={`mt-3 rounded-lg px-3 py-2 text-[12.5px] ${reply.ok ? 'bg-warm text-ink' : 'bg-clay/10 text-ink'}`}
          >
            {reply.message}
          </p>
        )}
      </div>

      {history.length > 0 && (
        <div className="border-mist border-t px-5 py-3">
          <p className="text-[11px] font-semibold tracking-wide text-faint uppercase">Pedidos feitos</p>
          <ul className="mt-1.5 flex flex-col gap-2">
            {[...history].reverse().map((r, i) => (
              <li key={`${r.at}-${i}`} className="text-[12.5px]">
                <p className="text-ink">
                  <b>{UBER_REFUND_REASONS[r.reason as UberRefundReason] ?? r.reason}</b> ·{' '}
                  {formatCurrency(r.amountCents)}
                </p>
                <p className="text-mid">
                  {r.ok ? 'Enviado' : 'Não enviado'} por {r.by}
                  {when(r.at) ? `, ${when(r.at)}` : ''}
                </p>
                {!r.ok && <p className="text-faint">{r.message}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
