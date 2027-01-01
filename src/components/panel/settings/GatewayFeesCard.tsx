'use client';
import { useState } from 'react';

import { Row, Divider, Info, Toggle, Num } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconCard } from '@/components/ui/Icon';
import { cardPctKey, CARD_FEE_INSTALLMENTS, normalizeFees } from '@/lib/payments/gatewayFees';
import { cardInstallmentTotalCents } from '@/lib/payments/orderPricing';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { formatCurrency, formatDate } from '@/lib/utils/format';

/* ── Taxas da AbacatePay ───────────────────────────────────────────────── */
export function GatewayFeesCard({
  settings,
  set,
  isAdmin,
  onReprice,
}: {
  settings: StoreSettings;
  onReprice: () => Promise<{ ok: boolean; text: string }>;
  set: (k: keyof StoreSettings, v: string | number | boolean) => void;
  isAdmin: boolean;
}) {
  const f = normalizeFees(settings);
  const [repricing, setRepricing] = useState(false);
  const [repriceMsg, setRepriceMsg] = useState({ ok: true, text: '' });
  const checked = settings.abacateFeeCheckedAt ? new Date(settings.abacateFeeCheckedAt) : null;
  const example = 30000;
  const exampleCard = cardInstallmentTotalCents(
    { productsCents: example, couponDiscountCents: 0, shippingCents: 0 },
    1,
    f,
  );
  const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  return (
    <Card
      variant="painel"
      icon={IconCard}
      title="Taxas da AbacatePay"
      desc="O que a AbacatePay desconta de cada venda. Repassando, a loja recebe o valor cheio"
    >
      {settings.abacateFeeNotice && (
        <div
          role="status"
          className="border flex items-start justify-between gap-3 rounded-xl border-amber-200 bg-amber-50 px-3.5 py-3 dark:border-amber-900 dark:bg-amber-950/40"
        >
          <p className="text-[15px] leading-relaxed text-amber-900 sm:text-[13.5px] dark:text-amber-100">
            {settings.abacateFeeNotice}
          </p>
          <button
            type="button"
            onClick={() => set('abacateFeeNotice', '')}
            className="shrink-0 text-[15px] font-semibold text-amber-900 underline underline-offset-2 sm:text-[13px] dark:text-amber-100"
          >
            Entendi
          </button>
        </div>
      )}

      <p className="-mb-1 text-[15px] font-bold text-ink sm:text-[14px]">PIX</p>
      <Row>
        <Num
          label="Taxa por PIX (R$)"
          money
          value={f.abacateFeePixCents / 100}
          onChange={v => isAdmin && set('abacateFeePixCents', Math.round(Math.min(10, Math.max(0, v)) * 100))}
          min={0}
          max={10}
          hint={
            checked
              ? `Conferida sozinha numa cobrança real em ${formatDate(checked)}.`
              : 'Conferida sozinha no próximo PIX pago no site.'
          }
        />
      </Row>
      <Toggle
        label="Incluir no preço de cada produto"
        checked={f.abacateFeePixInPrice}
        disabled={!isAdmin}
        onChange={v => set('abacateFeePixInPrice', v)}
        hint={
          f.abacateFeePixInPrice
            ? `Cada produto custa ${formatCurrency(f.abacateFeePixCents)} a mais no site. Se a AbacatePay mudar a taxa, os preços se ajustam sozinhos.`
            : 'A loja paga a taxa do PIX.'
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={repricing}
          onClick={async () => {
            setRepricing(true);
            setRepriceMsg({ ok: true, text: '' });
            try {
              setRepriceMsg(await onReprice());
            } catch {
              setRepriceMsg({ ok: false, text: 'Sem conexão. Tente de novo.' });
            } finally {
              setRepricing(false);
            }
          }}
          className="border border-mist rounded-full px-4 py-2 text-[15px] font-semibold text-ink hover:bg-warm disabled:opacity-50 sm:text-[13.5px]"
        >
          {repricing ? 'Atualizando os preços…' : 'Aplicar nos preços agora'}
        </button>
        {repriceMsg.text && (
          <p
            role="status"
            className={`text-[15px] sm:text-[13px] ${repriceMsg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}
          >
            {repriceMsg.text}
          </p>
        )}
      </div>
      <p className="-mt-2 text-[15px] leading-relaxed text-faint sm:text-[13px]">
        Refaz o preço de todos os produtos com o acréscimo e a taxa salvos. Mudando a taxa ou o interruptor, isso
        acontece sozinho ao salvar.
      </p>

      <Divider label="Cartão" />
      <p className="-mb-1 text-[15px] leading-relaxed text-mid sm:text-[13px]">
        Taxa (%) de cada parcelamento, como no painel da AbacatePay (Financeiro, Cartão). Muda com o prazo de
        recebimento: os valores de fábrica são os do prazo de 30 dias.
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {CARD_FEE_INSTALLMENTS.map(n => (
          <Num
            key={n}
            label={n === 1 ? 'À vista' : `${n}x`}
            value={f[cardPctKey(n)]}
            min={0}
            max={30}
            onChange={v => isAdmin && set(cardPctKey(n), Math.min(30, Math.max(0, v)))}
          />
        ))}
      </div>
      <Row>
        <Num
          label="Mais, por cobrança (R$)"
          money
          value={f.abacateFeeCardFixedCents / 100}
          onChange={v => isAdmin && set('abacateFeeCardFixedCents', Math.round(Math.min(10, Math.max(0, v)) * 100))}
          min={0}
          max={10}
        />
      </Row>
      <Toggle
        label="Cobrar do cliente no total do cartão"
        checked={f.abacateFeeCardToCustomer}
        disabled={!isAdmin}
        onChange={v => set('abacateFeeCardToCustomer', v)}
        hint={
          f.abacateFeeCardToCustomer
            ? `Ex.: pedido de ${formatCurrency(example)} à vista ou em até 3x no cartão sai ${formatCurrency(exampleCard)}, e a loja recebe pelo menos ${formatCurrency(example)}. O checkout mostra a linha "Taxa do cartão".`
            : `A loja paga a taxa do cartão (${pct(f.abacateFeeCardPct1x)} + ${formatCurrency(f.abacateFeeCardFixedCents)} à vista).`
        }
      />
      {!isAdmin && <Info>Só o administrador muda as taxas.</Info>}
    </Card>
  );
}
