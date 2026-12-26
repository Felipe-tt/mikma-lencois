import { WhatsAppInline } from '@/components/contact/WhatsApp';
import { estimatedDate } from '@/lib/shipping/deliveryDate';
import { formatCurrency } from '@/lib/utils/format';

import { CarrierIcon } from './CarrierIcon';
import { TAG } from './checkoutHelpers';
import type { CheckoutModel } from './checkoutModel';

// Opções de frete.
export function ShippingOptions({ f }: { f: CheckoutModel }) {
  const {
    step,
    addr,
    shippingOptions,
    selectedShipping,
    setSelShip,
    shippingLoading,
    shippingError,
    setQuotedCep,
    quoteShipping,
  } = f;
  return (
    <>
      {/* Opções de frete */}
      <div>
        <p className="mb-3 text-[13px] font-semibold text-ink">Opção de entrega</p>
        {shippingLoading ? (
          // Mesmo tamanho da lista que vem (três opções, em geral):
          // antes era uma linha só e o pagamento pulava para baixo.
          <div
            role="status"
            className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
          >
            <div className="flex min-h-[76px] items-center gap-3 px-4 text-sm text-faint">
              <span className="spinner-dark shrink-0" aria-hidden="true" />
              Calculando opções para o CEP {addr.cep}…
            </div>
            {[0, 1].map(i => (
              <div key={i} aria-hidden="true" className="flex min-h-[76px] items-center gap-4 px-4">
                <span className="border-mist h-5 w-5 shrink-0 rounded-full border-2" />
                <span className="flex flex-1 flex-col gap-2">
                  <span className="h-3 w-28 animate-pulse rounded-full bg-mist/70" />
                  <span className="h-2.5 w-20 animate-pulse rounded-full bg-mist/50" />
                </span>
                <span className="h-3 w-14 animate-pulse rounded-full bg-mist/70" />
              </div>
            ))}
          </div>
        ) : shippingError ? (
          <div
            role="alert"
            className="border flex items-center justify-between rounded-2xl border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-600"
          >
            {shippingError}
            <button
              type="button"
              onClick={() => {
                setQuotedCep('');
                quoteShipping(addr.cep);
              }}
              className="ml-3 inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-semibold text-red-700 underline underline-offset-2"
            >
              Tentar de novo
            </button>
          </div>
        ) : shippingOptions.length > 0 ? (
          <div
            role="radiogroup"
            aria-label="Opção de entrega"
            className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
          >
            {shippingOptions.map(opt => {
              const sel = selectedShipping?.carrier === opt.carrier;
              return (
                <button
                  key={opt.carrier}
                  type="button"
                  role="radio"
                  aria-checked={sel}
                  onClick={() => setSelShip(opt)}
                  className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:outline-none ${sel ? 'bg-warm' : 'hover:bg-paper'}`}
                >
                  {/* Radio: o ponto cresce do centro em 150 ms ao escolher (antes
                                só aparecia), igual nas outras escolhas desta etapa. */}
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${sel ? 'border-ink' : 'border-faint-l'}`}
                  >
                    {sel && (
                      <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                    )}
                  </span>
                  {/* Icon */}
                  <span className="shrink-0 text-faint">
                    <CarrierIcon carrier={opt.carrier} />
                  </span>
                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-ink">{opt.label}</span>
                      {opt.tag && opt.tag !== 'local' && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${TAG[opt.tag]?.cls}`}
                        >
                          {TAG[opt.tag]?.label}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-faint">
                      {opt.whenLabel
                        ? opt.whenLabel
                        : opt.carrier === 'pickup'
                          ? 'Pronto para retirar hoje, no horário da loja'
                          : opt.estimatedDays === 0
                            ? 'Chega hoje'
                            : `Recebe ${estimatedDate(opt.estimatedDays)}`}
                    </p>
                  </div>
                  {/* Preço */}
                  <span
                    className={`shrink-0 text-sm font-bold ${opt.priceCents === 0 ? 'text-emerald-700' : 'text-ink'}`}
                  >
                    {opt.priceCents === 0 ? 'Grátis' : formatCurrency(opt.priceCents)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : step === 3 ? (
          // Sem opção: diz o que fazer em vez de parar aqui.
          <div className="border border-mist rounded-2xl px-4 py-3.5 text-[13px] leading-relaxed text-mid">
            <p className="font-semibold text-ink">
              Não achamos entrega para o CEP <span className="whitespace-nowrap">{addr.cep}</span>.
            </p>
            <p className="mt-1">
              Confira o CEP no endereço acima (toque em Editar). Se estiver certo, fale com a gente que combinamos a
              entrega.
            </p>
            <WhatsAppInline
              label="Combinar pelo WhatsApp"
              className="mt-2.5 text-[13px] font-semibold text-ink"
              message={`Olá! Estou comprando no site da Mikma e não apareceu entrega para o CEP ${addr.cep}.`}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
