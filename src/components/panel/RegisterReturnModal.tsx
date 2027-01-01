'use client';
import { collection, doc, setDoc } from 'firebase/firestore';
import { useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { IconX } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { savedOrQueued } from '@/lib/platform/queuedWrite';
import { defaultReturnMethod, returnMethodOptions, type ReturnMethod } from '@/lib/returns/returnRequest';
import { staffActor } from '@/lib/staff/staffActor';
import type { Order, ReturnItem, ReturnType } from '@/types';

export const METHOD_NAME: Record<ReturnMethod, string> = {
  correios: 'Correios',
  uber: 'Uber busca no cliente',
  loja: 'Cliente entrega na loja',
};
/** Caminhos que a equipe pode escolher: os do pedido e sempre Correios. */
const teamMethods = (order: Parameters<typeof returnMethodOptions>[0]): ReturnMethod[] => [
  ...new Set<ReturnMethod>([...returnMethodOptions(order), 'correios']),
];

interface Props {
  order: Order;
  customerName?: string;
  onClose: () => void;
  onDone: () => void;
}

export function RegisterReturnModal({ order, customerName, onClose, onDone }: Props) {
  const { user } = useAuth();
  const [type, setType] = useState<ReturnType>('troca');
  const [selected, setSelected] = useState<Record<number, number>>({}); // índice do item -> quantidade
  const [reason, setReason] = useState('');
  // Por onde as peças voltam: o mesmo jeito da entrega por padrão (antes
  // ficava sempre Correios, mesmo em pedido entregue pela Uber).
  const [method, setMethod] = useState<ReturnMethod>(() => defaultReturnMethod(order));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleItem(i: number, max: number) {
    setSelected(prev => {
      const next = { ...prev };
      if (i in next) delete next[i];
      else next[i] = 1;
      return next;
    });
    void max;
  }

  function setQty(i: number, qty: number, max: number) {
    setSelected(prev => ({ ...prev, [i]: Math.min(Math.max(1, qty), max) }));
  }

  async function submit() {
    if (saving) return; // botão com aria-disabled enquanto registra
    const chosenIndexes = Object.keys(selected).map(Number);
    if (chosenIndexes.length === 0) {
      setError('Escolha ao menos um item.');
      return;
    }
    if (!reason.trim()) {
      setError('Descreve rapidamente o motivo.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const items: ReturnItem[] = chosenIndexes.map(i => {
        const it = order.items[i];
        return {
          sku: it.sku,
          productId: it.productId,
          productName: it.productName,
          variant: it.variant,
          quantity: selected[i],
          ...(it.swapSku && it.swapQtyPerUnit ? { swapSku: it.swapSku, swapQtyPerUnit: it.swapQtyPerUnit } : {}),
        };
      });
      const ref = doc(collection(db, 'returns'));
      const write = setDoc(ref, {
        orderId: order.id,
        userId: order.userId,
        customerName: customerName || '',
        type,
        reason: reason.trim(),
        devolverPor: method,
        items,
        status: 'solicitada',
        restocked: false,
        createdAt: new Date().toISOString(),
        // Nome, nunca o e-mail: o cliente lê a própria troca.
        createdBy: staffActor(user),
      });
      // Confirma ao cliente, por e-mail, que o pedido de troca foi registrado
      // (Decreto 7.962/2013, art. 5º, § 4º). Sem conexão, a troca já ficou salva.
      // Sem sinal ela fica na fila do aparelho: não prende o botão (a pessoa
      // tentava de novo e criava duas) e o e-mail sai quando a troca chegar.
      write.then(() => callApi(`/api/painel/trocas/${ref.id}/avisar`, { method: 'POST' })).catch(() => {});
      await savedOrQueued(write);
      onDone();
    } catch (err) {
      console.error('[registrar-troca] falha ao salvar', err);
      setError('Não deu pra salvar agora. Tenta de novo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Overlay
      onClose={onClose}
      variant="responsive"
      labelledBy="return-title"
      // Um toque fora do quadro não joga fora o que já foi preenchido.
      dismissible={!reason.trim() && Object.keys(selected).length === 0}
      className="bg-paper flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-w-md sm:rounded-2xl sm:border sm:border-mist"
    >
      {close => (
        <>
          <div className="border-mist flex shrink-0 items-center justify-between border-b px-5 py-4">
            <p id="return-title" className="text-[15px] font-bold text-ink sm:text-[14px]">
              Registrar troca ou devolução
            </p>
            <button
              type="button"
              onClick={close}
              className="-m-3 flex h-12 w-12 items-center justify-center rounded-lg text-faint transition-[color,background-color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90"
              aria-label="Fechar"
            >
              <IconX size={18} />
            </button>
          </div>

          <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
            <div className="border border-mist grid grid-cols-2 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setType('troca')}
                aria-pressed={type === 'troca'}
                className={`rounded-lg py-2 text-[15px] font-bold transition-colors sm:text-[13px] ${type === 'troca' ? 'bg-ink text-paper' : 'text-mid'}`}
              >
                Troca
              </button>
              <button
                type="button"
                onClick={() => setType('devolucao')}
                aria-pressed={type === 'devolucao'}
                className={`rounded-lg py-2 text-[15px] font-bold transition-colors sm:text-[13px] ${type === 'devolucao' ? 'bg-ink text-paper' : 'text-mid'}`}
              >
                Devolução
              </button>
            </div>

            <div>
              <p className="mb-2 text-[15px] font-bold text-faint sm:text-[13px]">Quais itens</p>
              <div className="flex flex-col gap-2">
                {order.items.map((it, i) => (
                  <label
                    key={i}
                    className="border border-mist flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5"
                  >
                    <input
                      type="checkbox"
                      checked={i in selected}
                      onChange={() => toggleItem(i, it.quantity)}
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium text-ink sm:text-[13px]">{it.productName}</p>
                      <p className="text-[15px] text-faint sm:text-[12px]">
                        {it.variant.size} · {it.variant.fabric}
                        {it.variant.colorName ? ` · ${it.variant.colorName}` : ''} · comprou {it.quantity}
                      </p>
                    </div>
                    {i in selected && it.quantity > 1 && (
                      // Botões em vez de campo: digitar "2" com o "1" ali virava 12, que
                      // caía no máximo e devolvia peça a mais.
                      <div
                        className="flex shrink-0 items-center"
                        // Dentro do rótulo da peça: tocar no número desmarcava a peça.
                        onClick={e => e.preventDefault()}
                      >
                        <button
                          type="button"
                          onClick={() => setQty(i, selected[i] - 1, it.quantity)}
                          disabled={selected[i] <= 1}
                          aria-label={`Diminuir ${it.productName}`}
                          className="border border-mist flex size-11 items-center justify-center rounded-full text-lg text-ink transition-colors hover:bg-warm disabled:opacity-40"
                        >
                          −
                        </button>
                        <span aria-live="polite" className="w-8 text-center text-[15px] font-bold text-ink">
                          {selected[i]}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty(i, selected[i] + 1, it.quantity)}
                          disabled={selected[i] >= it.quantity}
                          aria-label={`Aumentar ${it.productName}`}
                          className="border border-mist flex size-11 items-center justify-center rounded-full text-lg text-ink transition-colors hover:bg-warm disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[15px] font-bold text-faint sm:text-[13px]">Como as peças voltam</p>
              <div role="radiogroup" aria-label="Como as peças voltam" className="flex flex-wrap gap-2">
                {teamMethods(order).map(v => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={method === v}
                    onClick={() => setMethod(v)}
                    className={`border h-9 rounded-full px-3.5 text-[15px] transition-colors sm:text-[12px] ${method === v ? 'border-ink bg-ink font-semibold text-paper' : 'border-mist text-ink hover:border-ink'}`}
                  >
                    {METHOD_NAME[v]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="ret-motivo" className="mb-2 block text-[15px] font-bold text-faint sm:text-[13px]">
                Motivo
              </label>
              <textarea
                id="ret-motivo"
                value={reason}
                onChange={e => setReason(e.target.value)}
                rows={3}
                placeholder="Ex: cliente pediu tamanho errado, veio com defeito de costura..."
                className="border border-mist bg-white w-full resize-none rounded-xl px-3 py-2 text-[15px] focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-[13px] dark:bg-warm"
              />
            </div>

            {error && (
              <p role="alert" className="text-[15px] text-red-600 sm:text-[12px]">
                {error}
              </p>
            )}
          </div>

          <div className="border-mist shrink-0 border-t px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">
            <button
              onClick={submit}
              aria-disabled={saving || undefined}
              aria-busy={saving}
              className="btn-sending inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] aria-disabled:active:scale-100 sm:text-[13px]"
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  Registrando…
                </>
              ) : (
                'Registrar'
              )}
            </button>
          </div>
        </>
      )}
    </Overlay>
  );
}
