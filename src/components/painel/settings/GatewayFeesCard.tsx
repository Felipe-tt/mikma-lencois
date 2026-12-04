'use client';
import { computeCardTotalCents } from '@/lib/orderPricing';
import { cardFeeFor, normalizeFees } from '@/lib/gatewayFees';
import { useState } from 'react';
import type { StoreSettings } from '@/lib/store-settings';
import { formatCurrency } from '@/lib/utils/format';
import { Card, Row, Divider, Info, Toggle, Num } from '@/components/painel/settings/fields';

/* ── Taxas da AbacatePay ───────────────────────────────────────────────── */
export function GatewayFeesCard({ settings, set, isAdmin, onReprice }: {
  settings: StoreSettings;
  onReprice: () => Promise<string>;
  set: (k: keyof StoreSettings, v: string | number | boolean) => void;
  isAdmin: boolean;
}) {
  const f = normalizeFees(settings);
  const [repricing, setRepricing] = useState(false);
  const [repriceMsg, setRepriceMsg] = useState('');
  const checked = settings.abacateFeeCheckedAt ? new Date(settings.abacateFeeCheckedAt) : null;
  const example = 20000;
  const exampleCard = computeCardTotalCents({ productsCents: example, couponDiscountCents: 0, shippingCents: 0, feeRate: 0, cardFee: cardFeeFor(f, 1) });
  const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  const tiers: Array<[string, keyof StoreSettings, number]> = [
    ['À vista', 'abacateFeeCardPct1x', f.abacateFeeCardPct1x],
    ['2x a 6x', 'abacateFeeCardPct2a6', f.abacateFeeCardPct2a6],
    ['7x a 12x', 'abacateFeeCardPct7a12', f.abacateFeeCardPct7a12],
  ];
  return (
    <Card icon="card" title="Taxas da AbacatePay" desc="O que a AbacatePay desconta de cada venda. Repassando, a loja recebe o valor cheio">
      {settings.abacateFeeNotice && (
        <div role="status" className="border flex items-start justify-between gap-3 rounded-xl border-amber-200 bg-amber-50 px-3.5 py-3 dark:border-amber-900 dark:bg-amber-950/40">
          <p className="text-[12px] leading-relaxed text-amber-900 dark:text-amber-100">{settings.abacateFeeNotice}</p>
          <button type="button" onClick={() => set('abacateFeeNotice', '')} className="shrink-0 text-[11.5px] font-semibold text-amber-900 underline underline-offset-2 dark:text-amber-100">Entendi</button>
        </div>
      )}

      <p className="-mb-1 text-[10px] font-bold tracking-[0.16em] text-faint uppercase">PIX</p>
      <Row>
        <Num label="Taxa por PIX (R$)" money value={f.abacateFeePixCents / 100}
          onChange={v => isAdmin && set('abacateFeePixCents', Math.round(Math.min(10, Math.max(0, v)) * 100))} min={0} max={10}
          hint={checked ? `Conferida sozinha numa cobrança real em ${checked.toLocaleDateString('pt-BR')}.` : 'Conferida sozinha no próximo PIX pago no site.'} />
      </Row>
      <Toggle label="Incluir no preço de cada produto" checked={f.abacateFeePixInPrice} disabled={!isAdmin}
        onChange={v => set('abacateFeePixInPrice', v)}
        hint={f.abacateFeePixInPrice
          ? `Cada produto custa ${formatCurrency(f.abacateFeePixCents)} a mais no site. Se a AbacatePay mudar a taxa, os preços se ajustam sozinhos.`
          : 'A loja paga a taxa do PIX.'} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={repricing}
          onClick={async () => { setRepricing(true); setRepriceMsg(''); try { setRepriceMsg(await onReprice()); } finally { setRepricing(false); } }}
          className="border border-mist rounded-full px-4 py-2 text-[12.5px] font-semibold text-ink hover:bg-warm disabled:opacity-50">
          {repricing ? 'Atualizando os preços…' : 'Aplicar nos preços agora'}
        </button>
        {repriceMsg && <p role="status" className="text-[12px] text-emerald-700 dark:text-emerald-400">{repriceMsg}</p>}
      </div>
      <p className="-mt-2 text-[11px] leading-relaxed text-faint">Refaz o preço de todos os produtos com o acréscimo e a taxa salvos. Mudando a taxa ou o interruptor, isso acontece sozinho ao salvar.</p>

      <Divider label="Cartão" />
      <div className="grid grid-cols-3 gap-2">
        {tiers.map(([label, key, value]) => (
          <Num key={key} label={label} value={value} min={0} max={20}
            onChange={v => isAdmin && set(key, Math.min(20, Math.max(0, v)))} />
        ))}
      </div>
      <Row>
        <Num label="Mais, por cobrança (R$)" money value={f.abacateFeeCardFixedCents / 100}
          onChange={v => isAdmin && set('abacateFeeCardFixedCents', Math.round(Math.min(10, Math.max(0, v)) * 100))} min={0} max={10} />
      </Row>
      <Toggle label="Cobrar do cliente no total do cartão" checked={f.abacateFeeCardToCustomer} disabled={!isAdmin}
        onChange={v => set('abacateFeeCardToCustomer', v)}
        hint={f.abacateFeeCardToCustomer
          ? `Ex.: pedido de ${formatCurrency(example)} à vista no cartão sai ${formatCurrency(exampleCard)}, e a loja recebe ${formatCurrency(example)}. O checkout mostra a linha "Taxa do cartão".`
          : `A loja paga a taxa do cartão (${pct(f.abacateFeeCardPct1x)} + ${formatCurrency(f.abacateFeeCardFixedCents)} à vista).`} />
      {!isAdmin && <Info>Só o administrador muda as taxas.</Info>}
    </Card>
  );
}
