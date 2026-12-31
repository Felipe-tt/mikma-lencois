import { useEffect, useId, useRef, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconCheck } from '@/components/ui/Icon';
import { loadSoldOnShelf } from '@/lib/inventory/soldOnShelf';
import { plural } from '@/lib/shared/plural';

import { isBigJump, qtyProblem, type StockActionKind } from './stockQty';
import type { InventoryItem } from './stockShared';

export function InlineActionForm({
  item,
  kind,
  available,
  submitting,
  onCancel,
  onConfirm,
}: {
  item: InventoryItem;
  kind: StockActionKind;
  available: number;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (qty: number, note: string) => void;
}) {
  // Texto, não número: o campo apagado virava 0 e a correção zerava o
  // estoque sem ninguém ter digitado zero.
  const [qty, setQty] = useState(String(kind === 'correcao' ? item.quantity : 1));
  // Já vendidas pelo site e ainda na loja: entram na contagem da mão.
  const [sold, setSold] = useState(0);
  const touchedRef = useRef(false);
  useEffect(() => {
    if (kind !== 'correcao') return;
    let alive = true;
    loadSoldOnShelf()
      .then(all => {
        const n = all[item.id] ?? 0;
        if (!alive || n === 0) return;
        setSold(n);
        if (!touchedRef.current) setQty(String(item.quantity + n));
      })
      .catch(() => {
        /* o salvar confere de novo e avisa se não der */
      });
    return () => {
      alive = false;
    };
  }, [kind, item.id]); // eslint-disable-line react-hooks/exhaustive-deps -- só ao abrir
  const inStore = item.quantity + sold;
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const qtyRef = useRef<HTMLInputElement>(null);
  const qtyId = useId();
  const noteId = useId();
  const errorId = useId();
  const title =
    kind === 'venda'
      ? 'Quantas você vendeu na loja?'
      : kind === 'entrada'
        ? 'Quantas chegaram?'
        : kind === 'perda'
          ? 'Quantas estragaram ou sumiram?'
          : 'Quantas peças você tem agora, contando na mão?';
  const qtyLabel = kind === 'correcao' ? 'Tenho agora' : 'Quantidade';
  const placeholder =
    kind === 'venda'
      ? 'Ex.: cliente do bairro'
      : kind === 'entrada'
        ? 'Ex.: chegou do fornecedor'
        : kind === 'perda'
          ? 'Ex.: manchou na vitrine'
          : 'Ex.: contei na terça';

  async function submit() {
    if (submitting || checking) return;
    const problem = qtyProblem(qty, kind);
    if (problem) {
      setError(problem);
      qtyRef.current?.focus();
      return;
    }
    const n = Number(qty);
    // 100 no lugar de 10: um número grande pede uma conferência em
    // palavras. Venda ou perda acima do que tem já pergunta lá no salvar.
    const overStock = (kind === 'venda' || kind === 'perda') && n > available;
    if (!overStock && isBigJump(kind, n, inStore)) {
      setChecking(true);
      const { confirmed } = await confirmDialog({
        message: kind === 'correcao' ? `Mudar de ${inStore} para ${n} peças?` : `São ${n} peças mesmo?`,
        detail:
          kind === 'correcao'
            ? `Você vai dizer que tem ${plural(n, 'peça', 'peças')} na loja. Confira se não digitou um zero a mais.`
            : `Você digitou ${n}. Confira se não digitou um zero a mais.`,
        confirmLabel: `Sim, ${n}`,
        cancelLabel: 'Corrigir o número',
      });
      setChecking(false);
      if (!confirmed) {
        requestAnimationFrame(() => qtyRef.current?.focus());
        return;
      }
    }
    onConfirm(n, note);
  }

  return (
    // Formulário de verdade: Enter no número ou na observação confirma, Esc
    // cancela (antes só o toque nos botões fazia algo).
    <form
      onSubmit={e => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={e => {
        if (e.key === 'Escape' && !submitting) {
          e.preventDefault();
          onCancel();
        }
      }}
      className="border bg-white flex flex-col gap-2.5 rounded-xl border-clay-l/30 p-3 dark:bg-warm"
    >
      <p className="text-[15px] font-bold text-ink sm:text-[14px]">{title}</p>
      {kind === 'perda' && (
        <p className="-mt-1 text-[15px] text-mid sm:text-[12.5px]">
          Elas saem do estoque e ficam no histórico como estragadas ou perdidas.
        </p>
      )}
      {kind === 'correcao' && (
        <p className="-mt-1 text-[15px] text-mid sm:text-[12.5px]">
          {sold > 0 ? (
            <>
              Pelo sistema são {inStore}: {item.quantity} para vender e {sold} já{' '}
              {sold === 1 ? 'vendida que ainda não saiu' : 'vendidas que ainda não saíram'}. Conte todas juntas.
            </>
          ) : (
            <>O sistema tinha {plural(item.quantity, 'peça', 'peças')}. Digite o número certo e confirme.</>
          )}
        </p>
      )}
      <div className="flex gap-2">
        <div className="w-24 shrink-0">
          <label htmlFor={qtyId} className="mb-1 block text-[15px] font-semibold text-mid sm:text-[12px]">
            {qtyLabel}
          </label>
          <input
            id={qtyId}
            type="number"
            min={0}
            inputMode="numeric"
            ref={qtyRef}
            value={qty}
            autoFocus
            disabled={submitting}
            aria-invalid={error ? true : false}
            aria-describedby={error ? errorId : undefined}
            // Abre com o número selecionado: digitar 3 troca o 1 por 3 (antes virava 13).
            onFocus={e => e.currentTarget.select()}
            enterKeyHint="done"
            onChange={e => {
              touchedRef.current = true;
              setQty(e.target.value);
              if (error) setError(null);
            }}
            className={`border h-12 w-full rounded-xl text-center text-[18px] font-bold focus:outline-none disabled:opacity-50 ${error ? 'border-red-600' : 'border-clay-l/40'}`}
          />
        </div>
        <div className="flex-1">
          <label htmlFor={noteId} className="mb-1 block text-[15px] font-semibold text-mid sm:text-[12px]">
            Anotação <span className="font-normal text-faint">(se quiser)</span>
          </label>
          <input
            id={noteId}
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={placeholder}
            disabled={submitting}
            enterKeyHint="done"
            className="border border-mist h-12 w-full rounded-xl px-3 text-[16px] focus:ring-2 focus:ring-clay-l/20 focus:outline-none disabled:opacity-50"
          />
        </div>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-[15px] font-semibold text-red-700 sm:text-[13px] dark:text-red-400"
        >
          {error}
        </p>
      )}
      {kind !== 'correcao' && (
        <p className="text-[15px] text-faint sm:text-[12.5px]">
          Tem {plural(available, 'peça', 'peças')} para vender agora.
        </p>
      )}
      <div className="mt-0.5 flex gap-2">
        <button
          type="submit"
          disabled={submitting || checking}
          aria-busy={submitting || undefined}
          className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-ink text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50 sm:text-[14px]"
        >
          <IconCheck size={14} /> {submitting ? 'Salvando…' : 'Confirmar'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="border border-mist h-12 flex-1 rounded-xl text-[15px] font-semibold text-mid transition-colors hover:bg-warm disabled:opacity-50 sm:text-[14px]"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
