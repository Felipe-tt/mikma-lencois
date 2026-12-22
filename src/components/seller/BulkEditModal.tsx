'use client';

/**
 * Alterar vários produtos de uma vez (lista de produtos do painel): preço
 * da loja física (o do site sai pela regra das Configurações), aparecer ou
 * não no site, e peso. Mostra antes como fica e grava tudo de uma vez pela
 * /api/painel/produtos/massa.
 */

import { useEffect, useState } from 'react';
import { Overlay } from '@/components/ui/Overlay';
import { auth } from '@/lib/firebase/client';
import { formatCurrency, parseBrlToCents } from '@/lib/utils/format';
import { sitePriceCents, type SitePriceRule } from '@/lib/sitePrice';
import { applyPriceChange, currentStorePrice, type BulkChanges, type PriceChange } from '@/lib/bulkProducts';
import type { Product } from '@/types';
import { withStorePrice } from '@/lib/productInternal';
import { loadInternalStorePrices } from '@/lib/productInternalClient';

type Action = 'preco' | 'visibilidade' | 'peso';
type PriceMode = PriceChange['mode'];

const PRICE_MODES: { mode: PriceMode; label: string; hint: string }[] = [
  { mode: 'set', label: 'Preço novo', hint: 'Mesmo preço da loja para todos' },
  { mode: 'pct', label: 'Aumentar ou baixar %', hint: 'Ex.: 10 aumenta 10%, -5 baixa 5%' },
  { mode: 'add', label: 'Somar ou tirar R$', hint: 'Ex.: 15 soma R$ 15, -10 tira R$ 10' },
];

const parseNumber = (raw: string) => {
  const n = Number(raw.trim().replace(/\s/g, '').replace(',', '.'));
  return raw.trim() && Number.isFinite(n) ? n : null;
};

/** O que o formulário pede, ou null se ainda não está completo. */
function priceChangeFrom(mode: PriceMode, raw: string): PriceChange | null {
  if (mode === 'set') {
    const cents = parseBrlToCents(raw);
    return cents && cents > 0 ? { mode, cents } : null;
  }
  const n = parseNumber(raw);
  if (n === null || n === 0) return null;
  return mode === 'pct' ? { mode, pct: n } : { mode, cents: Math.round(n * 100) };
}

type Props = {
  products: Product[];
  rule: SitePriceRule;
  onClose: () => void;
  onDone: (message: string) => void;
};

export function BulkEditModal({ products, rule, onClose, onDone }: Props) {
  const [action, setAction] = useState<Action>('preco');
  const [mode, setMode] = useState<PriceMode>('pct');
  const [priceRaw, setPriceRaw] = useState('');
  const [active, setActive] = useState(true);
  const [weightRaw, setWeightRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Preço da loja física de cada um, que fica no interno (lib/productInternal):
  // a prévia parte dele, como o servidor ao gravar.
  const [internal, setInternal] = useState<Map<string, { storePrice?: unknown }> | null>(null);
  const idsKey = products.map(p => p.id).join(',');
  useEffect(() => {
    let cancelled = false;
    loadInternalStorePrices(idsKey.split(',')).then(m => { if (!cancelled) setInternal(m); });
    return () => { cancelled = true; };
  }, [idsKey]);

  const priceChange = action === 'preco' ? priceChangeFrom(mode, priceRaw) : null;
  const weight = parseNumber(weightRaw);
  const preview = priceChange && internal ? products.map(p => {
    const before = currentStorePrice(withStorePrice(p, internal.get(p.id)));
    const after = applyPriceChange(before, priceChange);
    return { p, before, after, site: after === null ? null : sitePriceCents(after, rule) };
  }) : [];
  const invalid = preview.filter(r => r.after === null);

  const changes: BulkChanges | null =
    action === 'preco' ? (priceChange && internal && invalid.length === 0 ? { price: priceChange } : null)
    : action === 'visibilidade' ? { active }
    : weight !== null && weight > 0 && weight <= 30 ? { weightKg: weight } : null;

  async function save(close: () => void) {
    if (!changes) return;
    setSaving(true); setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sessão expirada. Atualize a página e entre novamente.');
      const res = await fetch('/api/painel/produtos/massa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: products.map(p => p.id), changes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Erro ao salvar (status ${res.status})`);
      const n = data.updated ?? products.length;
      onDone(`${n} produto${n === 1 ? '' : 's'} alterado${n === 1 ? '' : 's'}.`);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  const tab = (a: Action, label: string) => (
    <button
      type="button" role="tab" aria-selected={action === a} onClick={() => { setAction(a); setError(''); }}
      className={`flex-1 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors ${action === a ? 'bg-paper text-ink shadow-sm' : 'text-faint hover:text-ink'}`}
    >
      {label}
    </button>
  );

  return (
    <Overlay
      onClose={onClose}
      labelledBy="bulk-title"
      className="bg-paper flex max-h-[88dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-2xl p-5 shadow-xl"
    >
      {close => (<>
        <div>
          <h2 id="bulk-title" className="text-[15px] font-bold text-ink">Alterar {products.length} produto{products.length === 1 ? '' : 's'}</h2>
          <p className="mt-1 text-[12px] text-faint">A mesma alteração vale para todos os selecionados.</p>
        </div>

        <div role="tablist" aria-label="O que alterar" className="flex gap-1 rounded-xl bg-warm p-1">
          {tab('preco', 'Preço')}
          {tab('visibilidade', 'Aparecer no site')}
          {tab('peso', 'Peso')}
        </div>

        {action === 'preco' && (
          <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label="Como mudar o preço" className="flex flex-col gap-1.5">
              {PRICE_MODES.map(m => (
                <label key={m.mode} className={`border flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${mode === m.mode ? 'border-ink bg-warm' : 'border-mist hover:bg-warm/50'}`}>
                  <input type="radio" name="bulk-price-mode" checked={mode === m.mode} onChange={() => { setMode(m.mode); setPriceRaw(''); }} className="accent-ink" />
                  <span className="text-[13px]"><strong className="font-semibold text-ink">{m.label}</strong><span className="block text-[11px] text-faint">{m.hint}</span></span>
                </label>
              ))}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-mid">
                {mode === 'set' ? 'Preço da loja (R$)' : mode === 'pct' ? 'Porcentagem (%)' : 'Valor (R$)'}
              </span>
              <input
                value={priceRaw} onChange={e => setPriceRaw(e.target.value)} inputMode="decimal" autoFocus
                placeholder={mode === 'set' ? '129,90' : mode === 'pct' ? '10' : '15'}
                className="input-sm w-full"
              />
            </label>
            <p className="text-[11px] leading-relaxed text-faint">
              Muda o preço da loja física; o preço do site sai dele com o acréscimo das Configurações, como no cadastro.
            </p>
            {preview.length > 0 && (
              <div className="border border-mist overflow-hidden rounded-xl">
                <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 bg-warm px-3 py-2 text-[10px] font-bold tracking-[0.12em] text-faint uppercase">
                  <span>Produto</span><span className="text-right">Loja</span><span className="text-right">Site</span>
                </div>
                <ul className="max-h-56 divide-y divide-mist overflow-y-auto">
                  {preview.map(({ p, before, after, site }) => (
                    <li key={p.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-3 py-2 text-[12px]">
                      <span className="truncate text-ink">{p.name}</span>
                      <span className="tabular-nums text-right text-mid">
                        <span className="text-faint line-through">{formatCurrency(before)}</span>{' '}
                        {after === null ? <span className="font-semibold text-red-700">inválido</span> : <span className="font-semibold text-ink">{formatCurrency(after)}</span>}
                      </span>
                      <span className="tabular-nums text-right font-semibold text-ink">{site === null ? '-' : formatCurrency(site)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {invalid.length > 0 && (
              <p role="alert" className="text-[12px] text-red-700">
                {invalid.length} produto{invalid.length === 1 ? '' : 's'} ficaria{invalid.length === 1 ? '' : 'm'} com preço zero ou negativo. Ajuste o valor.
              </p>
            )}
          </div>
        )}

        {action === 'visibilidade' && (
          <div role="radiogroup" aria-label="Aparecer no site" className="flex flex-col gap-1.5">
            {[{ v: true, label: 'Mostrar no site', hint: 'Os clientes veem e podem comprar' }, { v: false, label: 'Esconder do site', hint: 'Some da loja; continua no painel' }].map(o => (
              <label key={String(o.v)} className={`border flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${active === o.v ? 'border-ink bg-warm' : 'border-mist hover:bg-warm/50'}`}>
                <input type="radio" name="bulk-active" checked={active === o.v} onChange={() => setActive(o.v)} className="accent-ink" />
                <span className="text-[13px]"><strong className="font-semibold text-ink">{o.label}</strong><span className="block text-[11px] text-faint">{o.hint}</span></span>
              </label>
            ))}
          </div>
        )}

        {action === 'peso' && (
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-mid">Peso de cada unidade embalada (kg)</span>
            <input value={weightRaw} onChange={e => setWeightRaw(e.target.value)} inputMode="decimal" autoFocus placeholder="0,8" className="input-sm w-full" />
            <span className="text-[11px] text-faint">Usado para calcular o frete.</span>
          </label>
        )}

        {error && <p role="alert" className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => save(close)} disabled={saving || !changes} className="btn-primary flex-1 py-2.5 text-[13px] disabled:opacity-50">
            {saving ? <><span className="spinner" />Salvando…</> : `Aplicar em ${products.length} produto${products.length === 1 ? '' : 's'}`}
          </button>
          <button type="button" onClick={close} className="border border-mist rounded-xl px-4 py-2.5 text-[13px] font-medium text-mid transition-colors hover:bg-warm hover:text-ink">
            Cancelar
          </button>
        </div>
      </>)}
    </Overlay>
  );
}
