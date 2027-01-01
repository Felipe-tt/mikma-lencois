import { useState } from 'react';

import { PreviewButton } from '@/components/panel/PreviewModal';
import { GatewayFeesCard } from '@/components/panel/settings/GatewayFeesCard';
import { TableEditor } from '@/components/panel/settings/SettingsEditors';
import { Info, F, Num } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconReceipt, IconRuler, IconShield } from '@/components/ui/Icon';
import { sitePriceCents, siteRuleFrom } from '@/lib/catalog/sitePrice';
import { callApi } from '@/lib/platform/callApi';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { formatCurrency } from '@/lib/utils/format';

import { MoreOptions } from './MoreOptions';
import type { PreviewId, SetSetting } from './settingsForm';

// Aba Produtos: preço no site, medidas da embalagem e taxas.
export function ProductTab({
  settings,
  set,
  setPreview,
  isAdmin,
  priceMsg,
  precosPendentes,
}: {
  settings: StoreSettings;
  set: SetSetting;
  setPreview: (p: PreviewId) => void;
  isAdmin: boolean;
  priceMsg: string;
  precosPendentes: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <Card
        variant="painel"
        icon={IconReceipt}
        title="Preço no site"
        desc="No cadastro você digita o preço da loja física. O site cobra esse preço mais o acréscimo daqui, para cobrir troca e frete das vendas pela internet."
      >
        <Num
          label="Acréscimo no site (%)"
          value={settings.sitePriceMarkupPct ?? 0}
          onChange={v => set('sitePriceMarkupPct', Math.min(100, Math.max(0, v)))}
          min={0}
          max={100}
          hint={
            (settings.sitePriceMarkupPct ?? 0) === 0
              ? 'Sem acréscimo: o site cobra o mesmo preço da loja.'
              : 'Vale para todos os produtos. No cadastro você digita o preço da loja.'
          }
        />
        <div className="mt-4">
          <p className="mb-2 text-[15px] font-semibold text-mid sm:text-[13px]">Como fica o preço</p>
          <div role="radiogroup" aria-label="Como fica o preço" className="grid grid-cols-2 gap-2">
            {(
              [
                ['exato', 'Valor exato'],
                ['90', 'Terminar em ,90'],
              ] as const
            ).map(([value, label]) => {
              const on = (settings.sitePriceRounding ?? 'exato') === value;
              const example = sitePriceCents(9900, {
                ...siteRuleFrom(settings),
                rounding: value,
              });
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set('sitePriceRounding', value)}
                  className={`border rounded-xl px-3.5 py-3 text-left transition-colors ${on ? 'border-ink bg-warm' : 'border-mist hover:border-mist-d'}`}
                >
                  <span className="block text-[15px] font-semibold text-ink sm:text-[14px]">{label}</span>
                  <span className="tabular-nums mt-0.5 block text-[15px] text-mid sm:text-[13px]">
                    R$ 99,00 na loja vira {formatCurrency(example)}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[15px] leading-snug text-mid sm:text-[13px]">
            Ao salvar uma mudança aqui, o site refaz o preço de todos os produtos sozinho.
          </p>
          {priceMsg && (
            <p
              role="status"
              className={`mt-3 text-[15px] sm:text-[13px] ${precosPendentes ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}
            >
              {priceMsg}
            </p>
          )}
        </div>
      </Card>

      <Card
        variant="painel"
        icon={IconRuler}
        title="Medidas da embalagem"
        desc="As medidas do cartão que vai dentro de cada pacote. O cliente vê na página do produto, embaixo do tamanho que escolhe."
        aside={<PreviewButton onClick={() => setPreview('sizeguide')} />}
      >
        <Info>
          Copie do cartão da embalagem: o <strong>lençol</strong> em largura × comprimento × altura (ex.: 88 × 188 × 40)
          e a <strong>fronha</strong> em largura × comprimento (ex.: 50 × 70). O site escreve sozinho “01 Lençol (88 ×
          188 × 40 cm) / 01 fronha (50 × 70 cm)”: Solteiro com 1 fronha, os outros com 2. A calculadora de tamanhos do
          site usa esses mesmos números. Para a fronha avulsa, crie uma linha “Par de fronhas” e preencha só a fronha.
        </Info>
        <TableEditor
          measures
          colsJson={settings.sizeGuideColumns}
          rowsJson={settings.sizeGuideRows}
          onRowsChange={v => set('sizeGuideRows', v)}
        />
        <F
          label="Recado embaixo das medidas"
          value={settings.sizeGuideNote ?? ''}
          onChange={v => set('sizeGuideNote', v)}
          placeholder="Medidas podem variar ±2 cm após lavagem. Recomendamos lavar antes do primeiro uso."
          hint="Opcional. Aparece para o cliente logo abaixo das medidas."
        />
        <details className="border border-mist rounded-xl">
          <summary className="cursor-pointer px-3 py-3 text-[15px] text-mid select-none sm:text-[14px]">
            Nomes das colunas (só mexa se souber)
          </summary>
          <div className="px-3 pt-2 pb-3">
            <ColumnsField value={settings.sizeGuideColumns} onChange={v => set('sizeGuideColumns', v)} />
          </div>
        </details>
      </Card>

      <MoreOptions desc="Frases de garantia no produto e taxas do pagamento. Quase nunca precisa mexer.">
        <Card
          variant="painel"
          icon={IconShield}
          title="Frases de garantia no produto"
          desc="3 frases curtas que aparecem na página de cada produto, embaixo do botão de comprar."
          aside={<PreviewButton onClick={() => setPreview('trust')} />}
        >
          <F
            label="Frase 1"
            value={settings.productTrust1 ?? ''}
            onChange={v => set('productTrust1', v)}
            placeholder="Entrega local em Blumenau: cerca de 1h depois de sair da loja"
          />
          <F
            label="Frase 2"
            value={settings.productTrust2 ?? ''}
            onChange={v => set('productTrust2', v)}
            placeholder="Frete para todo o Brasil com rastreio"
          />
          <F
            label="Frase 3"
            value={settings.productTrust3 ?? ''}
            onChange={v => set('productTrust3', v)}
            placeholder="Pagamento PIX com confirmação imediata"
            hint="Frase em branco: o site usa o exemplo. Só escreva o que a loja cumpre de verdade."
          />
        </Card>

        <GatewayFeesCard
          settings={settings}
          set={set}
          isAdmin={isAdmin}
          onReprice={async () => {
            const { res, data: out } = await callApi<{ products: number }>('/api/painel/precos-site', {
              method: 'POST',
            });
            return {
              ok: res.ok,
              text: res.ok
                ? `Preços do site atualizados em ${out.products ?? 0} ${out.products === 1 ? 'produto' : 'produtos'}.`
                : (out.error ?? 'Não deu para atualizar os preços agora. Tente de novo.'),
            };
          }}
        />
      </MoreOptions>
    </div>
  );
}

const columnsJson = (text: string) =>
  JSON.stringify(
    text
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  );

/**
 * O que a pessoa digita fica como está enquanto valer pelas colunas salvas:
 * refeito a cada letra, a vírgula e o espaço do fim sumiam na hora e não dava
 * para acrescentar coluna.
 */
function ColumnsField({ value, onChange }: { value: string | undefined; onChange: (v: string) => void }) {
  const [typed, setTyped] = useState('');
  let saved = '';
  try {
    saved = JSON.parse(value || '[]').join(', ');
  } catch {
    /* tabela antiga ilegível: campo vazio */
  }
  return (
    <F
      label="Peças (separadas por vírgula; a primeira é o nome do tamanho)"
      value={columnsJson(typed) === columnsJson(saved) ? typed : saved}
      onChange={v => {
        setTyped(v);
        onChange(columnsJson(v));
      }}
      placeholder="Tamanho, Lençol, Fronha"
    />
  );
}
