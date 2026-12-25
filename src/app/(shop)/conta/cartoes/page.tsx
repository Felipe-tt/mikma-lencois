'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { BrandMark, brandName } from '@/components/checkout/CardBrands';
import { useAuth } from '@/components/providers/AuthContext';
import { BackLink } from '@/components/ui/BackLink';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { setReturnTo } from '@/lib/auth/returnTo';
import { deleteSavedCard, fetchSavedCards, updateSavedCard, type SavedCard } from '@/lib/payments/savedCards.client';
import { userMessage } from '@/lib/platform/userMessage';
import { formatDate } from '@/lib/utils/format';

/**
 * Cartões salvos da conta: apelido, cartão padrão e remover. O número do
 * cartão nunca passa pela loja (fica com a AbacatePay); por isso não dá
 * para "editar" o cartão em si: para trocar, salva-se outro no checkout.
 */
export default function CartoesPage() {
  const { user, isGuest, loading } = useAuth();
  const router = useRouter();
  const [cards, setCards] = useState<SavedCard[] | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!loading && (!user || isGuest)) {
      setReturnTo('/conta/cartoes');
      router.replace('/entrar');
    }
  }, [user, isGuest, loading, router]);

  async function load() {
    try {
      setCards(await fetchSavedCards());
      setError('');
    } catch (err) {
      setError(userMessage(err, 'Não foi possível carregar os cartões.'));
      setCards(c => c ?? []);
    }
  }
  useEffect(() => {
    if (!user || isGuest) return;
    let cancelled = false;
    fetchSavedCards()
      .then(list => {
        if (!cancelled) setCards(list);
      })
      .catch(err => {
        if (!cancelled) {
          setError(userMessage(err, 'Não foi possível carregar os cartões.'));
          setCards([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, isGuest]);

  async function act(run: () => Promise<void>, done: string) {
    setError('');
    setStatus('');
    try {
      await run();
      setStatus(done);
      await load();
    } catch (err) {
      setError(userMessage(err, 'Não deu certo. Tente de novo.'));
    }
  }

  async function remove(card: SavedCard) {
    const { confirmed } = await confirmDialog({
      message: `Remover o ${brandName(card.brand)} final ${card.lastFour}?`,
      detail:
        'Ele sai da sua conta e não aparece mais no checkout. Para usar de novo, é só digitar e salvar numa próxima compra.',
      confirmLabel: 'Remover',
      variant: 'danger',
    });
    if (confirmed) await act(() => deleteSavedCard(card.id), 'Cartão removido.');
  }

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href="/conta">Área do cliente</BackLink>
          <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
            Cartões salvos
          </h1>
          <p className="mt-2 max-w-[56ch] text-[13px] leading-relaxed text-mid">
            Para pagar com um toque nas próximas compras. O número do cartão não fica com a Mikma: guardamos só a
            bandeira e o final.
          </p>
        </div>
      </div>

      <div className="container-shop flex max-w-2xl flex-col gap-4 py-6 pb-20 sm:py-8">
        <p
          role="status"
          aria-live="polite"
          className={status ? 'text-[13px] font-medium text-emerald-700 dark:text-emerald-400' : 'sr-only'}
        >
          {status}
        </p>
        {error && (
          <p
            role="alert"
            className="border rounded-xl border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
          >
            {error}
          </p>
        )}

        {cards === null ? (
          <div className="flex flex-col gap-3">
            {[0, 1].map(i => (
              <div key={i} className="skeleton h-[88px] !rounded-2xl" />
            ))}
          </div>
        ) : cards.length === 0 ? (
          <div className="border flex flex-col gap-4 rounded-3xl border-dashed border-mist-d px-6 py-8">
            <div>
              <p className="font-display text-[1.35rem] leading-tight text-ink">Nenhum cartão salvo</p>
              <p className="mt-1.5 max-w-[52ch] text-[13px] leading-relaxed text-mid">
                Na próxima compra com cartão, marque &quot;Salvar este cartão para as próximas compras&quot; e ele
                aparece aqui.
              </p>
            </div>
            <Link href="/produtos" className="btn-primary self-start">
              Ver produtos
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {cards.map(card => (
              <CardRow
                key={card.id}
                card={card}
                onRename={label =>
                  act(() => updateSavedCard(card.id, { label }), label ? 'Apelido salvo.' : 'Apelido removido.')
                }
                onDefault={() => act(() => updateSavedCard(card.id, { isDefault: true }), 'Cartão padrão alterado.')}
                onRemove={() => remove(card)}
              />
            ))}
          </ul>
        )}

        {cards && cards.length > 0 && (
          <p className="flex items-start gap-2 text-[12px] leading-relaxed text-faint">
            <svg
              aria-hidden="true"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="mt-0.5 shrink-0"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0110 0v4" />
            </svg>
            Para trocar um cartão, salve o novo numa compra e remova o antigo aqui. Cartão vencido ou bloqueado é
            recusado no pagamento, e você escolhe outro na hora. Por segurança, entregar num endereço novo pede o cartão
            digitado uma vez.
          </p>
        )}
      </div>
    </div>
  );
}

function CardRow({
  card,
  onRename,
  onDefault,
  onRemove,
}: {
  card: SavedCard;
  onRename: (label: string) => Promise<void>;
  onDefault: () => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(card.label);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const title = `${brandName(card.brand)} •••• ${card.lastFour}`;

  return (
    <li className="border border-mist bg-paper rounded-2xl px-4 py-4 sm:px-5">
      <div className="flex items-center gap-3.5">
        <BrandMark brand={card.brand} className="h-8 w-12 rounded-md" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="tabular-nums text-[15px] font-semibold text-ink">{title}</span>
            {card.isDefault && (
              <span className="rounded-full bg-mist/70 px-2 py-0.5 text-[10px] font-semibold text-mid">Padrão</span>
            )}
          </p>
          <p className="truncate text-[12.5px] text-faint">
            {card.label || 'Sem apelido'}
            {card.lastUsedAt && <> · usado em {formatDate(card.lastUsedAt)}</>}
          </p>
        </div>
      </div>

      {editing ? (
        <form
          className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center"
          onSubmit={e => {
            e.preventDefault();
            run(async () => {
              await onRename(label.trim());
              setEditing(false);
            });
          }}
        >
          <label htmlFor={`label-${card.id}`} className="sr-only">
            Apelido do cartão {title}
          </label>
          <input
            id={`label-${card.id}`}
            value={label}
            onChange={e => setLabel(e.target.value)}
            maxLength={30}
            autoFocus
            placeholder="Ex.: Cartão pessoal"
            className="input-sm sm:flex-1"
            enterKeyHint="done"
            onKeyDown={e => {
              if (e.key === 'Escape') {
                setEditing(false);
                setLabel(card.label);
              }
            }}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="btn-primary h-11 gap-2 px-4 text-[13px] disabled:opacity-60 sm:h-10"
            >
              {busy ? (
                <>
                  <span className="spinner h-3.5 w-3.5" aria-hidden="true" /> Salvando…
                </>
              ) : (
                'Salvar'
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setLabel(card.label);
              }}
              className="h-11 rounded-full px-4 text-[13px] text-mid transition-colors hover:bg-warm hover:text-ink sm:h-10"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-2.5 -ml-3 flex flex-wrap items-center gap-x-1">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="h-11 rounded-full px-3 text-[13px] font-medium text-mid transition-colors hover:bg-warm hover:text-ink sm:h-9"
          >
            {card.label ? 'Editar apelido' : 'Dar um apelido'}
          </button>
          {!card.isDefault && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(onDefault)}
              className="h-11 rounded-full px-3 text-[13px] font-medium text-mid transition-colors hover:bg-warm hover:text-ink disabled:opacity-50 sm:h-9"
            >
              Usar como padrão
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => run(onRemove)}
            className="h-11 rounded-full px-3 text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 sm:h-9 dark:text-red-400 dark:hover:bg-red-500/10"
          >
            Remover
          </button>
        </div>
      )}
    </li>
  );
}
