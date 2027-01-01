'use client';

/**
 * Alterar vários produtos de uma vez (lista de produtos do painel): preço
 * da loja física (o do site sai pela regra das Configurações), aparecer ou
 * não no site, e peso. Mostra antes como fica e grava tudo de uma vez pela
 * /api/painel/produtos/massa.
 */

import { useEffect, useRef, useState } from 'react';

import { LoadFailed } from '@/components/ui/LoadFailed';
import { Overlay } from '@/components/ui/Overlay';
import {
  applyPriceChange,
  currentStorePrice,
  PCT_MAX,
  PCT_MIN,
  type BulkChanges,
  type PriceChange,
} from '@/lib/catalog/bulkProducts';
import { withStorePrice } from '@/lib/catalog/productInternal';
import { loadInternalStorePricesOrFail } from '@/lib/catalog/productInternal.client';
import { sitePriceCents, type SitePriceRule } from '@/lib/catalog/sitePrice';
import { auth } from '@/lib/firebase/client';
import { userMessage } from '@/lib/platform/userMessage';
import { parseBRL } from '@/lib/shared/parseBRL';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

type Action = 'preco' | 'visibilidade' | 'peso';
type PriceMode = PriceChange['mode'];

const PRICE_MODES: Array<{ mode: PriceMode; label: string; hint: string }> = [
  { mode: 'set', label: 'Preço novo', hint: 'Mesmo preço da loja para todos' },
  { mode: 'pct', label: 'Aumentar ou baixar %', hint: 'Ex.: 10% a mais ou 10% a menos em todos' },
  { mode: 'add', label: 'Somar ou tirar R$', hint: 'Ex.: R$ 15 a mais ou R$ 15 a menos em todos' },
];

const parseNumber = (raw: string) => {
  const n = Number(raw.trim().replace(/\s/g, '').replace(',', '.'));
  return raw.trim() && Number.isFinite(n) ? n : null;
};

/** O que o formulário pede, ou null se ainda não está completo. */
function priceChangeFrom(mode: PriceMode, raw: string, down: boolean): PriceChange | null {
  if (mode === 'set') {
    const amount = parseBRL(raw);
    return amount > 0 ? { mode, cents: Math.round(amount * 100) } : null;
  }
  const amount = parseNumber(raw);
  if (amount === null || amount <= 0) return null;
  const n = down ? -amount : amount;
  if (mode === 'pct' && (n < PCT_MIN || n > PCT_MAX)) return null;
  return mode === 'pct' ? { mode, pct: n } : { mode, cents: Math.round(n * 100) };
}

interface Props {
  products: Product[];
  rule: SitePriceRule;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function BulkEditModal({ products, rule, onClose, onDone }: Props) {
  const [action, setAction] = useState<Action>('preco');
  const [mode, setMode] = useState<PriceMode>('pct');
  const [priceRaw, setPriceRaw] = useState('');
  // O teclado de números do iPhone não tem o sinal de menos.
  const [down, setDown] = useState(false);
  const [active, setActive] = useState(true);
  const [weightRaw, setWeightRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const priceRef = useRef<HTMLInputElement>(null);
  // Preço da loja física de cada um, que fica no interno (lib/catalog/productInternal):
  // a prévia parte dele, como o servidor ao gravar.
  const [internal, setInternal] = useState<Map<string, { storePrice?: unknown }> | null>(null);
  const [pricesFailed, setPricesFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const idsKey = products.map(p => p.id).join(',');
  useEffect(() => {
    let cancelled = false;
    loadInternalStorePricesOrFail(idsKey.split(',')).then(
      m => {
        if (!cancelled) setInternal(m);
      },
      () => {
        if (!cancelled) setPricesFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [idsKey, attempt]);

  const priceChange = action === 'preco' ? priceChangeFrom(mode, priceRaw, down) : null;
  const weight = parseNumber(weightRaw);
  const preview =
    priceChange && internal
      ? products.map(p => {
          const before = currentStorePrice(withStorePrice(p, internal.get(p.id)));
          const after = applyPriceChange(before, priceChange);
          return { p, before, after, site: after === null ? null : sitePriceCents(after, rule) };
        })
      : [];
  const invalid = preview.filter(r => r.after === null);
  // Valor digitado que não dá para usar: antes o botão só ficava apagado,
  // sem dizer por quê.
  const priceHint =
    action === 'preco' && priceRaw.trim() && !priceChange
      ? mode === 'set'
        ? 'Digite o preço, por exemplo 129,90.'
        : mode === 'pct' && (parseNumber(priceRaw) ?? 0) > 0
          ? `De uma vez dá para baixar até ${-PCT_MIN}% ou aumentar até ${PCT_MAX}%.`
          : 'Digite um número diferente de zero, por exemplo 10.'
      : '';
  const weightHint =
    action === 'peso' && weightRaw.trim() && !(weight !== null && weight > 0 && weight <= 30)
      ? 'Use um peso entre 0,01 e 30 kg, por exemplo 0,8.'
      : '';

  const changes: BulkChanges | null =
    action === 'preco'
      ? priceChange && internal && invalid.length === 0
        ? { price: priceChange }
        : null
      : action === 'visibilidade'
        ? { active }
        : weight !== null && weight > 0 && weight <= 30
          ? { weightKg: weight }
          : null;

  async function save(close: () => void) {
    if (!changes || saving) return;
    setSaving(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sessão expirada. Atualize a página e entre novamente.');
      const res = await fetch('/api/painel/produtos/massa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ids: products.map(p => p.id),
          changes,
          // "Preço novo" pode repetir à vontade: dá no mesmo.
          ...(changes.price && mode !== 'set' ? { from: preview.map(r => r.before) } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.error === 'string' ? data.error : `Erro ao salvar (status ${res.status})`);
      }
      const n = data.updated ?? products.length;
      onDone(`${n} produto${n === 1 ? '' : 's'} alterado${n === 1 ? '' : 's'}.`);
      close();
    } catch (e) {
      setError(userMessage(e, 'Não foi possível salvar. Tente novamente.'));
    } finally {
      setSaving(false);
    }
  }

  const tab = (a: Action, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={action === a}
      onClick={() => {
        setAction(a);
        setError('');
      }}
      className={`min-h-12 flex-1 rounded-lg px-2 py-2 text-[15px] leading-tight font-semibold transition-[background-color,color,box-shadow] duration-150 sm:min-h-9 sm:text-[13px] ${action === a ? 'bg-paper text-ink shadow-sm' : 'text-faint hover:text-ink'}`}
    >
      {label}
    </button>
  );

  return (
    // No celular sobe de baixo como as outras folhas do painel (perto do
    // polegar); do sm para cima continua diálogo no meio da tela.
    <Overlay
      onClose={onClose}
      // Fechar no meio escondia a falha: parecia que os preços tinham mudado.
      dismissible={!saving}
      variant="responsive"
      labelledBy="bulk-title"
      className="bg-paper flex max-h-[88dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-3xl p-5 shadow-xl sm:rounded-2xl"
    >
      {close => (
        <form
          className="contents"
          onSubmit={e => {
            e.preventDefault();
            save(close);
          }}
        >
          <div>
            <h2 id="bulk-title" className="text-[15px] font-bold text-ink">
              Alterar {products.length} produto{products.length === 1 ? '' : 's'}
            </h2>
            <p className="mt-1 text-[15px] text-faint sm:text-[12px]">
              A mesma alteração vale para todos os selecionados.
            </p>
          </div>

          <div role="tablist" aria-label="O que alterar" className="flex gap-1 rounded-xl bg-warm p-1">
            {tab('preco', 'Preço')}
            {tab('visibilidade', 'No site')}
            {tab('peso', 'Peso')}
          </div>

          {action === 'preco' && (
            <div className="flex flex-col gap-3">
              <div role="radiogroup" aria-label="Como mudar o preço" className="flex flex-col gap-1.5">
                {PRICE_MODES.map(m => (
                  <label
                    key={m.mode}
                    className={`border flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${mode === m.mode ? 'border-ink bg-warm' : 'border-mist hover:bg-warm/50'}`}
                  >
                    <input
                      type="radio"
                      name="bulk-price-mode"
                      checked={mode === m.mode}
                      className="accent-ink"
                      // Escolheu o jeito: o campo do valor já fica pronto para digitar.
                      onChange={() => {
                        setMode(m.mode);
                        setPriceRaw('');
                        requestAnimationFrame(() => priceRef.current?.focus({ preventScroll: true }));
                      }}
                    />
                    <span className="text-[15px] sm:text-[13px]">
                      <strong className="font-semibold text-ink">{m.label}</strong>
                      <span className="block text-[15px] text-faint sm:text-[11px]">{m.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              {mode !== 'set' && (
                <div role="radiogroup" aria-label="Aumentar ou baixar" className="grid grid-cols-2 gap-1.5">
                  {[false, true].map(d => (
                    <button
                      key={String(d)}
                      type="button"
                      role="radio"
                      aria-checked={down === d}
                      onClick={() => setDown(d)}
                      className={`border min-h-12 rounded-xl text-[15px] font-semibold transition-colors sm:min-h-10 sm:text-[13px] ${down === d ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:bg-warm'}`}
                    >
                      {d ? 'Baixar' : 'Aumentar'}
                    </button>
                  ))}
                </div>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[15px] font-semibold text-mid sm:text-[12px]">
                  {mode === 'set' ? 'Preço da loja (R$)' : mode === 'pct' ? 'Porcentagem (%)' : 'Valor (R$)'}
                </span>
                <input
                  ref={priceRef}
                  value={priceRaw}
                  onChange={e => {
                    const raw = e.target.value;
                    // Quem digita "-5" no computador quer baixar.
                    if (mode !== 'set' && raw.startsWith('-')) setDown(true);
                    setPriceRaw(mode === 'set' ? raw : raw.replace('-', ''));
                  }}
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoComplete="off"
                  aria-invalid={!!priceHint || invalid.length > 0}
                  aria-describedby={priceHint ? 'bulk-price-hint' : undefined}
                  placeholder={mode === 'set' ? '129,90' : mode === 'pct' ? '10' : '15'}
                  className="input-sm w-full"
                />
                {priceHint && (
                  <span id="bulk-price-hint" className="text-[15px] text-red-700 sm:text-[11.5px]">
                    {priceHint}
                  </span>
                )}
              </label>
              <p className="text-[15px] leading-relaxed text-faint sm:text-[11px]">
                Muda o preço da loja física; o preço do site sai dele com o acréscimo das Configurações, como no
                cadastro.
              </p>
              {pricesFailed && (
                <LoadFailed
                  what="os preços de agora"
                  onRetry={() => {
                    setPricesFailed(false);
                    setAttempt(n => n + 1);
                  }}
                />
              )}
              {preview.length > 0 && (
                <div className="border border-mist overflow-hidden rounded-xl">
                  <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 bg-warm px-3 py-2 text-[15px] font-semibold text-faint sm:text-[13px]">
                    <span>Produto</span>
                    <span className="text-right">Loja</span>
                    <span className="text-right">Site</span>
                  </div>
                  <ul className="max-h-56 divide-y divide-mist overflow-y-auto">
                    {preview.map(({ p, before, after, site }) => (
                      <li
                        key={p.id}
                        className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-3 py-2 text-[15px] sm:text-[12px]"
                      >
                        <span className="truncate text-ink">{p.name}</span>
                        <span className="tabular-nums text-right text-mid">
                          <span className="text-faint line-through">{formatCurrency(before)}</span>{' '}
                          {after === null ? (
                            <span className="font-semibold text-red-700">inválido</span>
                          ) : (
                            <span className="font-semibold text-ink">{formatCurrency(after)}</span>
                          )}
                        </span>
                        <span className="tabular-nums text-right font-semibold text-ink">
                          {site === null ? '-' : formatCurrency(site)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {invalid.length > 0 && (
                <p role="alert" className="text-[15px] text-red-700 sm:text-[12px]">
                  {invalid.length} produto{invalid.length === 1 ? '' : 's'} ficaria{invalid.length === 1 ? '' : 'm'} com
                  preço zero ou negativo. Ajuste o valor.
                </p>
              )}
            </div>
          )}

          {action === 'visibilidade' && (
            <div role="radiogroup" aria-label="Aparecer no site" className="flex flex-col gap-1.5">
              {[
                { v: true, label: 'Mostrar no site', hint: 'Os clientes veem e podem comprar' },
                { v: false, label: 'Esconder do site', hint: 'Some da loja; continua no painel' },
              ].map(o => (
                <label
                  key={String(o.v)}
                  className={`border flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${active === o.v ? 'border-ink bg-warm' : 'border-mist hover:bg-warm/50'}`}
                >
                  <input
                    type="radio"
                    name="bulk-active"
                    checked={active === o.v}
                    onChange={() => setActive(o.v)}
                    className="accent-ink"
                  />
                  <span className="text-[15px] sm:text-[13px]">
                    <strong className="font-semibold text-ink">{o.label}</strong>
                    <span className="block text-[15px] text-faint sm:text-[11px]">{o.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          {action === 'peso' && (
            <label className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-mid sm:text-[12px]">Peso de uma peça embalada (kg)</span>
              <input
                value={weightRaw}
                onChange={e => setWeightRaw(e.target.value)}
                inputMode="decimal"
                autoFocus
                placeholder="0,8"
                enterKeyHint="done"
                autoComplete="off"
                aria-invalid={!!weightHint}
                aria-describedby="bulk-weight-hint"
                className="input-sm w-full"
              />
              <span
                id="bulk-weight-hint"
                className={`text-[15px] sm:text-[11px] ${weightHint ? 'text-red-700' : 'text-faint'}`}
              >
                {weightHint || 'Usado para calcular o frete.'}
              </span>
            </label>
          )}

          {error && (
            <p
              role="alert"
              className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-700 sm:text-[12px]"
            >
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={!saving && !changes}
              aria-disabled={saving || undefined}
              aria-busy={saving}
              className="btn-primary min-h-12 flex-1 py-2.5 text-[15px] disabled:opacity-50 sm:text-[13px]"
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  Salvando…
                </>
              ) : (
                `Aplicar em ${products.length} produto${products.length === 1 ? '' : 's'}`
              )}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="border border-mist min-h-12 rounded-xl px-4 py-2.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm hover:text-ink disabled:opacity-50 sm:text-[13px]"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </Overlay>
  );
}
