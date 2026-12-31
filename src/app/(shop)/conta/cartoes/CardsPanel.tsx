'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { BrandMark, brandName } from '@/components/checkout/CardBrands';
import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconLock } from '@/components/ui/Icon';
import { setReturnTo } from '@/lib/auth/returnTo';
import { deleteSavedCard, fetchSavedCards, updateSavedCard, type SavedCard } from '@/lib/payments/savedCards.client';
import { userMessage } from '@/lib/platform/userMessage';
import { formatDate } from '@/lib/utils/format';

// Lista e ações dos cartões (a parte interativa da página).
export function CardsPanel() {
  const { user, isGuest, loading } = useAuth();
  const router = useRouter();
  const [cards, setCards] = useState<SavedCard[] | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!loading && (!user || isGuest)) {
      setReturnTo('/conta/cartoes');
      pedirLogin(router);
    }
  }, [user, isGuest, loading, router]);

  async function load() {
    try {
      setCards(await fetchSavedCards());
      setError('');
    } catch (err) {
      setError(userMessage(err, 'Não foi possível carregar os cartões.'));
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
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, isGuest]);

  const retry = () => {
    setError('');
    load();
  };

  /** true = feito. `isDone`: a resposta se perdeu, mas a lista mostra que valeu. */
  async function act(
    run: () => Promise<void>,
    done: string,
    isDone?: (list: SavedCard[]) => boolean,
  ): Promise<boolean> {
    setError('');
    setStatus('');
    try {
      await run();
      setStatus(done);
      await load();
      return true;
    } catch (err) {
      const list = await fetchSavedCards().catch(() => null);
      if (list) setCards(list);
      if (list && isDone?.(list)) {
        setStatus(done);
        return true;
      }
      setError(userMessage(err, 'Não deu certo. Tente de novo.'));
      return false;
    }
  }

  async function remove(card: SavedCard) {
    const { confirmed } = await confirmDialog({
      message: `Remover o ${brandName(card.brand)} final ${card.lastFour}?`,
      detail:
        'Ele sai da sua conta e não aparece mais no checkout. Para usar de novo, é só digitar e salvar numa próxima compra.',
      confirmLabel: 'Remover',
      cancelLabel: 'Manter o cartão',
      variant: 'danger',
    });
    if (!confirmed) return;
    await act(
      () => deleteSavedCard(card.id),
      'Cartão removido.',
      list => !list.some(c => c.id === card.id),
    );
  }

  return (
    // Mesma margem do título: com max-w no próprio container, a lista ia para o meio da tela.
    <div className="container-shop flex flex-col gap-4 py-6 pb-20 sm:py-8">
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
          {error} <SessionExpiredLogin message={error} onDone={retry} className="text-red-800" />
        </p>
      )}

      {cards === null && error ? (
        <button type="button" onClick={retry} className="btn-outline self-start">
          Tentar de novo
        </button>
      ) : cards === null ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-4">
          {[0, 1].map(i => (
            <div key={i} className="skeleton h-[88px] !rounded-2xl" />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <EmptyState
          title="Nenhum cartão salvo"
          description='Na próxima compra com cartão, marque "Salvar este cartão para as próximas compras" e ele aparece aqui.'
          actions={[{ label: 'Ver produtos', href: '/produtos', variant: 'primary' }]}
        />
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-4">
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
        <p className="flex max-w-[80ch] items-start gap-2 text-[12px] leading-relaxed text-faint">
          <IconLock size={13} strokeWidth={2} strokeLinejoin="miter" className="mt-0.5 shrink-0" />
          Para trocar um cartão, salve o novo numa compra e remova o antigo aqui. Cartão vencido ou bloqueado é recusado
          no pagamento, e você escolhe outro na hora. Por segurança, entregar num endereço novo pede o cartão digitado
          uma vez.
        </p>
      )}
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
  onRename: (label: string) => Promise<boolean>;
  onDefault: () => Promise<unknown>;
  onRemove: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(card.label);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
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
              if (await onRename(label.trim())) setEditing(false);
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
