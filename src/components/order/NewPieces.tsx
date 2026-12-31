'use client';

import { useEffect, useMemo, useState } from 'react';

import { loadCatalog } from '@/lib/catalog/catalog.client';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { initialChoice, variantOnProductChange, effectiveVariant, type Choice } from '@/lib/returns/returnChoice';
import { formatCurrency } from '@/lib/utils/format';
import type { Order, Product } from '@/types';

export interface NewChoice {
  no: string;
  productId: string;
  variantId: string;
  quantity: number;
}
export interface Quote {
  diferencaCents: number;
  freteCents: number;
  saldoCents: number;
  freteLabel: string;
}

/**
 * Troca: a peça que o cliente quer no lugar de cada uma que devolve, e o
 * que isso custa (diferença de preço e frete do novo envio) ou devolve.
 * Defeito: a mesma peça, sem custo.
 */
export function NewPieces({
  order,
  qty,
  defeito,
  getToken,
  onChange,
}: {
  order: Order;
  qty: Record<string, number>;
  defeito: boolean;
  getToken: () => Promise<string>;
  onChange: (v: { novos: NewChoice[]; cotacao: Quote | null; pronto: boolean }) => void;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  // Começa sem tamanho e cor: o cliente escolhe (ver lib/returns/returnChoice).
  const [choices, setChoices] = useState<Record<string, Choice>>(() => initialChoice(order.items));
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState('');
  // "Tentar de novo": sem isso, a falha de um segundo travava o pedido de
  // troca, porque só mudar a peça refazia a conta.
  const [attempt, setAttempt] = useState(0);
  const [catalogFailed, setCatalogFailed] = useState(false);

  useEffect(() => {
    if (defeito) return;
    loadCatalog()
      .then(list => {
        setProducts(list);
        setCatalogFailed(false);
      })
      .catch(() => setCatalogFailed(true));
  }, [defeito, attempt]);

  const rows = order.items.filter(i => (qty[i.sku] ?? 0) > 0);
  const newChoices: NewChoice[] = useMemo(
    () =>
      rows.map(i => {
        const e = choices[i.sku] ?? { productId: i.productId, variantId: '' };
        const variants = products?.find(p => p.id === e.productId)?.variants;
        return { no: i.sku, productId: e.productId, variantId: effectiveVariant(e, variants), quantity: qty[i.sku] };
      }),
    [rows, choices, qty, products],
  );
  const missingChoice = newChoices.some(n => !n.variantId);
  const key = JSON.stringify(newChoices);

  // Cotação no servidor: preço da peça nova e frete até o endereço do pedido.
  // Mostra "calculando" na hora e busca depois de 350 ms sem mudança.
  /* eslint-disable react-hooks/set-state-in-effect -- cotação no servidor com debounce */
  useEffect(() => {
    if (defeito) {
      onChange({
        novos: newChoices.map(n => ({
          ...n,
          productId: order.items.find(i => i.sku === n.no)!.productId,
          variantId: order.items.find(i => i.sku === n.no)!.variant.id,
        })),
        cotacao: null,
        pronto: true,
      });
      return;
    }
    if (!newChoices.length || missingChoice) {
      setQuote(null);
      setQuoting(false);
      onChange({ novos: newChoices, cotacao: null, pronto: false });
      return;
    }
    let vivo = true;
    setQuoting(true);
    setError('');
    onChange({ novos: newChoices, cotacao: null, pronto: false });
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/orders/${order.id}/troca/cotacao`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken()}` },
          body: JSON.stringify({
            items: newChoices.map(n => ({ sku: n.no, quantity: n.quantity })),
            novos: newChoices,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!vivo) return;
        if (!res.ok) {
          setError(data.error ?? 'Não deu para calcular agora.');
          setQuote(null);
          onChange({ novos: newChoices, cotacao: null, pronto: false });
          return;
        }
        setQuote(data);
        onChange({ novos: newChoices, cotacao: data, pronto: true });
      } catch {
        if (!vivo) return;
        setQuote(null);
        setError('Sem conexão para calcular o valor.');
      } finally {
        if (vivo) setQuoting(false);
      }
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, defeito, attempt]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!rows.length) return null;

  if (defeito) {
    return (
      <p className="rounded-xl bg-warm/60 px-3 py-2.5 text-[12.5px] text-mid">
        Você recebe a mesma peça, nova. O envio é por nossa conta. Se preferir o dinheiro de volta, escreva isso abaixo,
        onde você conta o que aconteceu.
      </p>
    );
  }

  const retry = () => {
    setCatalogFailed(false);
    setError('');
    setAttempt(n => n + 1);
  };
  const noCatalog = catalogFailed && !products;
  let waiting = error || 'Calculando o valor…';
  if (noCatalog) waiting = 'Não deu para carregar as peças da loja.';
  else if (missingChoice) waiting = 'Escolha o tamanho e a cor da peça nova para ver o valor.';

  const original = (sku: string) => order.items.find(i => i.sku === sku)!;
  const categoryOf = (productId: string) => products?.find(p => p.id === productId)?.category;

  return (
    <div className="flex flex-col gap-3">
      <span className="text-[12px] font-semibold text-mid">Trocar por</span>
      {rows.map(i => {
        const choice = choices[i.sku];
        const cat = categoryOf(i.productId);
        const options = (products ?? []).filter(p => !cat || p.category === cat);
        const prod = products?.find(p => p.id === choice.productId);
        return (
          <div key={i.sku} className="border border-mist flex flex-col gap-2 rounded-xl p-3">
            <p className="text-[11.5px] text-faint">
              No lugar de: {original(i.sku).productName} · {variantLabel(original(i.sku).variant)}
            </p>
            <select
              aria-label={`Peça nova no lugar de ${i.productName}`}
              value={choice.productId}
              disabled={!products}
              onChange={e => {
                const p = products?.find(x => x.id === e.target.value);
                setChoices(s => ({
                  ...s,
                  [i.sku]: { productId: e.target.value, variantId: variantOnProductChange(p?.variants) },
                }));
              }}
              className="border border-mist bg-paper h-11 w-full min-w-0 truncate rounded-lg px-3 text-[14px] text-ink"
            >
              {!products && <option>{noCatalog ? 'Não carregou' : 'Carregando…'}</option>}
              {products && !prod && (
                <option value={choice.productId} disabled>
                  Escolha a peça
                </option>
              )}
              {options.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {prod && <p className="tabular-nums text-[12px] text-mid">{formatCurrency(prod.price)} cada</p>}
            {prod && prod.variants.length > 1 && (
              <select
                aria-label={`Tamanho e cor da peça nova no lugar de ${i.productName}`}
                value={effectiveVariant(choice, prod.variants)}
                onChange={e => setChoices(s => ({ ...s, [i.sku]: { ...s[i.sku], variantId: e.target.value } }))}
                className="border border-mist bg-paper h-11 w-full min-w-0 truncate rounded-lg px-3 text-[14px] text-ink"
              >
                <option value="" disabled>
                  Escolha o tamanho e a cor
                </option>
                {prod.variants.map(v => (
                  <option key={v.id} value={v.id}>
                    {variantLabel(v)}
                    {v.id === i.variant.id && prod.id === i.productId ? ' (a que você tem)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        );
      })}
      <div
        className="flex flex-col gap-0.5 rounded-xl bg-warm/60 px-3 py-2.5 text-[12.5px] text-mid"
        aria-live="polite"
      >
        {missingChoice || quoting || !quote ? (
          <span className="flex flex-wrap items-center justify-between gap-x-3">
            {waiting}
            {(noCatalog || (error && !missingChoice && !quoting)) && (
              <button
                type="button"
                onClick={retry}
                className="-my-2 h-11 font-semibold text-clay underline underline-offset-4 hover:text-ink"
              >
                Tentar de novo
              </button>
            )}
          </span>
        ) : (
          <>
            {quote.diferencaCents !== 0 && (
              <span className="flex justify-between">
                <span>Diferença de preço</span>
                <span className="tabular-nums">
                  {quote.diferencaCents > 0 ? '+ ' : '- '}
                  {formatCurrency(Math.abs(quote.diferencaCents))}
                </span>
              </span>
            )}
            <span className="flex justify-between">
              <span>Frete do novo envio ({quote.freteLabel})</span>
              <span className="tabular-nums">{formatCurrency(quote.freteCents)}</span>
            </span>
            <span className="flex justify-between pt-1 font-semibold text-ink">
              <span>
                {quote.saldoCents > 0 ? 'Você paga por PIX' : quote.saldoCents < 0 ? 'Você recebe de volta' : 'Total'}
              </span>
              <span className="tabular-nums">{formatCurrency(Math.abs(quote.saldoCents))}</span>
            </span>
            <span className="text-[11px] text-faint">
              A volta das peças é por nossa conta.{' '}
              {quote.saldoCents > 0 ? 'O PIX é gerado quando a troca for aprovada.' : ''}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
