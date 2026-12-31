import { Rolling } from '@/components/ui/Rolling';
import { onlyDigits } from '@/lib/shared/masks';
import { estimatedDate } from '@/lib/shipping/deliveryDate';
import { formatCurrency } from '@/lib/utils/format';

import type { BuyBoxModel } from './buyBoxModel';
import { SHIP_TAG } from './buyBoxShared';

// Calculadora de frete e prazo.
export function ShippingEstimateBox({ f }: { f: BuyBoxModel }) {
  const {
    product,
    setCep,
    shipLoading,
    shipOptions,
    shipError,
    setShipError,
    quotedCepRef,
    setCepTouched,
    shipListRef,
    calcShipping,
    dropQuote,
    cepMasked,
  } = f;
  return (
    <>
      {/* Calculadora de frete, padrão Amazon/ML "Calcule o frete" */}
      <div className="border-mist border-t pt-5">
        <p className="label mb-2.5">Calcular frete e prazo</p>
        <div className="flex gap-2">
          <input
            value={cepMasked}
            onChange={e => {
              setCep(e.target.value);
              setCepTouched(true);
              setShipError(null);
              const d = onlyDigits(e.target.value);
              if (d === quotedCepRef.current) return;
              // Outro CEP: o preço do anterior não fica embaixo dele, nem a
              // resposta que ainda vinha.
              dropQuote();
              if (d.length === 8) calcShipping(d, true);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') calcShipping();
            }}
            placeholder="00000-000"
            aria-label="CEP para calcular o frete"
            aria-invalid={shipError ? true : undefined}
            aria-describedby={shipError ? `frete-erro-${product.id}` : undefined}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={9}
            className={`border bg-paper h-11 min-w-0 flex-1 appearance-none rounded-full px-4 text-[13px] text-ink transition-[border-color,box-shadow] placeholder:text-faint focus:ring-2 focus:outline-none ${shipError ? 'border-red-400 focus:ring-red-400/20' : 'border-mist focus:border-clay/60 focus:ring-clay/[0.12]'}`}
          />
          {/* Largura fixa: o spinner no lugar do texto não muda o botão. */}
          <button
            onClick={() => {
              if (!shipLoading) calcShipping();
            }}
            aria-disabled={shipLoading || undefined}
            className="border flex h-11 w-[6.25rem] shrink-0 items-center justify-center rounded-full border-ink text-[12px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.97] aria-disabled:cursor-wait"
          >
            {shipLoading ? (
              <>
                <span className="spinner-dark" aria-hidden="true" />
                <span className="sr-only">Calculando</span>
              </>
            ) : (
              'Calcular'
            )}
          </button>
        </div>
        <a
          href="https://buscacepinter.correios.com.br/app/endereco/index.php"
          target="_blank"
          rel="noopener noreferrer"
          className="-mt-0.5 -mb-3 inline-block py-3 text-[11px] text-faint underline underline-offset-2 transition-colors hover:text-clay"
        >
          Não sei meu CEP
        </a>

        {shipError && (
          <p id={`frete-erro-${product.id}`} role="alert" className="mt-2 text-[12px] text-red-600">
            {shipError}
          </p>
        )}

        {/* Região viva: o leitor de tela anuncia as opções quando chegam.
              Recalculando, a lista anterior fica apagada até a nova. */}
        {/* scroll-mb: para acima da barra de compra fixa do celular. */}
        <div ref={shipListRef} aria-live="polite" aria-busy={shipLoading || undefined} className="scroll-mb-28">
          {shipOptions && shipOptions.length > 0 && (
            <div
              className={`border border-mist mt-3 flex animate-fade-in flex-col divide-y divide-mist overflow-hidden rounded-2xl transition-opacity duration-150 ${shipLoading ? 'opacity-50' : ''}`}
            >
              {shipOptions.map(o => (
                <div key={`${o.carrier}-${o.label}`} className="flex items-center justify-between px-3 py-2.5">
                  <div>
                    <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink">
                      {o.label}
                      {o.tag && SHIP_TAG[o.tag] && (
                        <span className="rounded-full bg-clay/10 px-2 py-px text-[10px] font-semibold whitespace-nowrap text-clay">
                          {SHIP_TAG[o.tag]}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-faint">
                      {o.whenLabel ??
                        (o.estimatedDays === 0
                          ? 'Hoje'
                          : `${o.estimatedDays} ${o.estimatedDays === 1 ? 'dia útil' : 'dias úteis'} · chega até ${estimatedDate(o.estimatedDays)}`)}
                    </p>
                  </div>
                  {/* Recotado (mudou a quantidade): o valor rola em vez de trocar seco. */}
                  <span className="tabular-nums text-[13px] font-semibold text-ink">
                    {o.priceCents === 0 ? (
                      'Grátis'
                    ) : (
                      <Rolling value={o.priceCents}>{formatCurrency(o.priceCents)}</Rolling>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          {shipOptions && shipOptions.length === 0 && (
            <p className="mt-2 text-[12px] text-mid">
              Ainda não entregamos nesse CEP. Confira o número ou chame a gente no WhatsApp.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
