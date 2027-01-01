import {
  IconAlert,
  IconMinusCircle,
  IconPlusCircle,
  IconEdit,
  IconPrint,
  IconChevronDown,
  IconX,
} from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { SwapText } from '@/components/ui/SwapText';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { ORDER_STOCK_SOURCE_LABEL } from '@/lib/inventory/stockHistory';

import { InlineActionForm } from './InlineActionForm';
import type { StockModel } from './stockModel';
import { type InventoryItem, timeAgo } from './stockShared';
import { waitingLabel } from './waiting';

// Cartão de um item: disponível, ações, estoque mínimo e histórico.
export function StockItemCard({ f, item }: { f: StockModel; item: InventoryItem }) {
  const {
    actionFor,
    setActionFor,
    submittingId,
    expandedId,
    setExpandedId,
    thresholdDraft,
    setThresholdDraft,
    available,
    isLow,
    waitingFor,
    applyMovement,
    applyCorrection,
    undoLast,
    quickSale,
    quickRestock,
    thresholdSaved,
    saveThreshold,
  } = f;
  const low = isLow(item);
  const avail = available(item);
  const waiting = waitingFor(item);
  const action = actionFor?.id === item.id ? actionFor.kind : null;
  const threshold = thresholdDraft[item.id] ?? item.lowStockThreshold;
  const history = [...(item.history || [])].reverse().slice(0, 10);
  const expanded = expandedId === item.id;
  const busy = submittingId === item.id;
  return (
    <div data-peca={item.id} className={`border ${low ? 'border-amber-200 bg-amber-50' : 'border-mist bg-paper'}`}>
      {/* Linha compacta -- sempre visível, pensada pra polegar */}
      <button
        onClick={() => setExpandedId(e => (e === item.id ? null : item.id))}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-snug font-semibold text-ink">{item.productName}</p>
          <p className="text-[15px] text-faint sm:text-[13px]">{variantLabel(item.variant)}</p>
          {waiting > 0 && (
            <p className="mt-0.5 text-[15px] font-semibold text-clay-d sm:text-[13px] dark:text-clay">
              {waitingLabel(waiting)}
            </p>
          )}
        </div>
        {low && <IconAlert size={16} className="shrink-0 text-amber-600" />}
        <div className="shrink-0 text-right leading-none">
          {/* "Vendi 1": o 5 desce rolando para 4, no lugar (antes trocava seco). */}
          <p className={`tabular-nums text-xl font-bold ${low ? 'text-amber-600' : 'text-ink'}`}>
            <Rolling value={avail}>{avail.toLocaleString('pt-BR')}</Rolling>
          </p>
          {/* Zero com "para vender" embaixo parecia número que faltou carregar. */}
          <p
            className={`mt-1 text-sm sm:text-[12px] ${avail <= 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-faint'}`}
          >
            {avail <= 0 ? 'acabou' : 'para vender'}
          </p>
        </div>
        <IconChevronDown
          size={14}
          strokeWidth={2}
          className={`shrink-0 text-faint transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Ações rápidas -- 1 toque cobre o caso mais comum (vender/repor 1 unidade) */}
      {/* O + sozinho não dizia o que fazia e "Outra qtd. / mais" era
                    abreviação: agora cada botão diz a ação em palavras. */}
      <div className="grid grid-cols-2 gap-2 px-4 pb-3">
        <button
          onClick={() => quickSale(item)}
          disabled={busy}
          className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-ink text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50 sm:text-[14px]"
        >
          <IconMinusCircle size={16} /> Vendi 1
        </button>
        <button
          onClick={() => quickRestock(item)}
          disabled={busy}
          className="border border-mist bg-paper flex h-12 items-center justify-center gap-1.5 rounded-xl text-[15px] font-bold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50 sm:text-[14px]"
        >
          <IconPlusCircle size={16} /> Chegou 1
        </button>
        {!expanded && (
          <button
            onClick={() => setExpandedId(item.id)}
            disabled={busy}
            className="col-span-2 -mb-1 flex min-h-12 items-center justify-center gap-1 text-[15px] font-semibold text-clay-d transition-colors hover:text-ink disabled:opacity-50 sm:text-[13px] dark:text-clay"
          >
            Vendeu ou chegou mais de 1? Corrigir o número
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-mist flex flex-col gap-3.5 border-t border-dashed px-4 pt-3.5 pb-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white border border-mist rounded-xl px-3 py-2.5 text-center dark:bg-warm">
              <p className="mb-1 text-sm leading-tight font-semibold text-faint sm:text-[12px]">
                Separadas para pedidos
              </p>
              <p className="text-lg font-bold text-mid">{item.reserved}</p>
            </div>
            <div className="bg-white border border-mist rounded-xl px-3 py-2.5 text-center dark:bg-warm">
              <p
                className={`mb-1 text-[15px] leading-tight font-semibold transition-colors duration-150 sm:text-[12px] ${thresholdSaved === item.id ? 'text-emerald-700 dark:text-emerald-400' : 'text-faint'}`}
              >
                <SwapText
                  show={thresholdSaved === item.id ? 'Aviso salvo' : 'Me avisar quando restar'}
                  options={['Me avisar quando restar', 'Aviso salvo']}
                />
              </p>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={threshold}
                onFocus={ev => ev.currentTarget.select()}
                enterKeyHint="done"
                onKeyDown={ev => {
                  if (ev.key === 'Enter') {
                    ev.preventDefault();
                    ev.currentTarget.blur();
                  }
                }}
                aria-label={`Avisar quando restar, ${item.productName}, ${variantLabel(item.variant)}`}
                onChange={ev => setThresholdDraft(d => ({ ...d, [item.id]: ev.target.value }))}
                onBlur={ev => saveThreshold(item, ev.target.value)}
                className="w-full rounded-xl border-none bg-transparent py-0 text-center text-lg font-bold text-mid focus:outline-none"
              />
            </div>
          </div>

          {action ? (
            <InlineActionForm
              item={item}
              kind={action}
              available={avail}
              submitting={busy}
              // O botão que abriu o formulário volta a existir só
              // depois de fechar: o foco vai para ele no quadro
              // seguinte (antes caía no começo da página).
              onCancel={() => {
                setActionFor(null);
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLButtonElement>(`[data-acao="${CSS.escape(`${item.id}:${action}`)}"]`)
                    ?.focus(),
                );
              }}
              onConfirm={(qty, note) => {
                if (action === 'venda') applyMovement(item, 'out', qty, note);
                else if (action === 'entrada') applyMovement(item, 'in', qty, note);
                else if (action === 'perda') applyMovement(item, 'out', qty, note, true);
                else applyCorrection(item, qty, note);
              }}
            />
          ) : (
            // Uma ação por linha, em palavras do dia a dia: os três
            // botões de 12px lado a lado ("Entrada + de 1") eram
            // difíceis de ler e de acertar com o dedo.
            <div className="flex flex-col gap-2">
              {(
                [
                  ['venda', 'Vendi mais de 1', <IconMinusCircle key="i" size={16} />],
                  ['entrada', 'Chegou mais de 1', <IconPlusCircle key="i" size={16} />],
                  // Perda tinha que ser feita pelo "Corrigir", fazendo a
                  // conta de cabeça do que sobrou.
                  ['perda', 'Estragou ou sumiu', <IconX key="i" size={16} />],
                  ['correcao', 'Corrigir o número (contei e está diferente)', <IconEdit key="i" size={16} />],
                ] as const
              ).map(([kind, label, icon]) => (
                <button
                  key={kind}
                  data-acao={`${item.id}:${kind}`}
                  onClick={() => setActionFor({ id: item.id, kind })}
                  disabled={busy}
                  className="border border-mist bg-paper flex min-h-12 items-center gap-2 rounded-xl px-4 text-left text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.98] disabled:opacity-50 sm:text-[14px]"
                >
                  <span className="shrink-0 text-mid">{icon}</span> {label}
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[15px] font-semibold text-mid sm:text-[13px]">
                Últimas mudanças{item.history?.length ? ` (${item.history.length})` : ''}
              </p>
              <a
                href={`/painel/estoque/pecas?etiquetar=${encodeURIComponent(item.id)}`}
                aria-label={`Gerar etiqueta, ${item.productName}, ${variantLabel(item.variant)}`}
                className="-my-2 inline-flex min-h-12 items-center gap-1 rounded-full px-2 text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink sm:text-[12px]"
              >
                <IconPrint size={12} /> Gerar etiqueta
              </a>
            </div>
            <div className="flex flex-col gap-1.5">
              {history.length === 0 ? (
                <p className="text-[15px] text-faint sm:text-[12px]">Nada mudou nesta peça ainda.</p>
              ) : (
                history.map((m, i) => (
                  <div key={i} className="flex items-center justify-between text-sm sm:text-[12px]">
                    <span
                      className={
                        m.type === 'out' ? 'text-red-600' : m.type === 'adjust' ? 'text-faint' : 'text-emerald-700'
                      }
                    >
                      {m.type === 'out' ? '−' : m.type === 'adjust' ? '±' : '+'}
                      {m.quantity} · {m.source ? `${ORDER_STOCK_SOURCE_LABEL[m.source]} · ` : ''}
                      {m.reason}
                      {m.by ? ` (${m.by})` : ''}
                    </span>
                    <span className="ml-2 flex shrink-0 items-center gap-2 text-faint">
                      {timeAgo(m.date)}
                      {i === 0 && m.type !== 'adjust' && !m.source && (
                        <button
                          onClick={() => undoLast(item)}
                          disabled={busy}
                          className="-my-3 min-h-12 px-1 text-red-700 underline disabled:opacity-50"
                        >
                          Desfazer
                        </button>
                      )}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
