import Link from 'next/link';

import { BrandMark, CardBrands, brandName } from '@/components/checkout/CardBrands';
import { CardFields } from '@/components/checkout/CardFields';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconCard, IconLock } from '@/components/ui/Icon';
import { PixIcon } from '@/components/ui/PixIcon';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Forma de pagamento: PIX ou cartão.
export function PaymentOptions({ f }: { f: CheckoutModel }) {
  const {
    isGuest,
    payMethod,
    setPayMethod,
    installments,
    setInstall,
    cardKey,
    setCardKey,
    setCardCanPay,
    cardRef,
    savedCards,
    cardChoice,
    setCardChoice,
    cardTouchedRef,
    saveCard,
    setSaveCard,
    cardMin,
    pixDiscountPct,
    subtotal,
    pixDiscount,
    pixTotal,
    cardTotalFor,
    savedChosen,
    creditTotal,
    cardAllowed,
    maxInstall,
    pixSaves,
    pixMissing,
    noFeeInstall,
    jurosFor,
    cardFeeCents,
    rateLabel,
  } = f;
  return (
    <>
      {/* Pagamento */}
      <div>
        <p className="mb-3 text-[13px] font-semibold text-ink">Forma de pagamento</p>
        <div
          role="radiogroup"
          aria-label="Forma de pagamento"
          className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
        >
          {/* PIX */}
          <button
            type="button"
            role="radio"
            aria-checked={payMethod === 'pix'}
            onClick={() => setPayMethod('pix')}
            className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors ${payMethod === 'pix' ? 'bg-warm' : 'hover:bg-paper'}`}
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${payMethod === 'pix' ? 'border-ink' : 'border-faint-l'}`}
            >
              {payMethod === 'pix' && (
                <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
              )}
            </span>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#32BCAD]/10">
              <PixIcon className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-ink">PIX</p>
                {pixDiscount > 0 ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                    {pixDiscountPct}% de desconto
                  </span>
                ) : (
                  pixSaves > 0 && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                      Mais barato
                    </span>
                  )
                )}
              </div>
              {pixSaves > 0 ? (
                <p className="mt-1 text-xs text-mid">
                  <strong className="tabular-nums text-[15px] font-bold text-ink">{formatCurrency(pixTotal)}</strong>{' '}
                  <span className="tabular-nums text-faint line-through">{formatCurrency(cardTotalFor(1))}</span>
                  <span className="mt-0.5 block font-semibold text-emerald-700 dark:text-emerald-400">
                    Você economiza {formatCurrency(pixSaves)} em relação ao cartão
                  </span>
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-faint">
                  {pixDiscount > 0
                    ? `${formatCurrency(pixTotal)} no PIX · você economiza ${formatCurrency(pixDiscount)}`
                    : 'Aprovação na hora'}
                </p>
              )}
              {pixMissing > 0 && (
                <p className="mt-1 text-[11px] text-faint">
                  Faltam {formatCurrency(pixMissing)} em produtos para ganhar {pixDiscountPct}% de desconto no PIX.
                </p>
              )}
            </div>
          </button>

          {/* Restrição da oferta dita às claras (Decreto 7.962/2013, art. 2º, VI):
                        antes o cartão só sumia, sem dizer por quê. */}
          {!cardAllowed && subtotal > 0 && (
            <p className="px-4 py-3 text-xs text-faint">
              Cartão de crédito em pedidos a partir de {formatCurrency(cardMin)}.
            </p>
          )}

          {/* Crédito */}
          {cardAllowed && (
            <div className={`transition-colors ${payMethod === 'credit' ? 'bg-warm' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={payMethod === 'credit'}
                onClick={() => {
                  if (!savedChosen) cardTouchedRef.current = true;
                  setPayMethod('credit');
                }}
                className={`flex w-full flex-col px-4 py-4 text-left transition-colors ${payMethod === 'credit' ? '' : 'hover:bg-paper'}`}
              >
                <div className="flex w-full items-center gap-4">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${payMethod === 'credit' ? 'border-ink' : 'border-faint-l'}`}
                  >
                    {payMethod === 'credit' && (
                      <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                    )}
                  </span>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mist">
                    <IconCard stroke="#705A48" strokeLinejoin="miter" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                      <p className="text-sm font-bold text-ink">Cartão de crédito</p>
                      <CardBrands />
                    </div>
                    <p className="mt-0.5 text-xs text-faint">
                      {noFeeInstall >= 2
                        ? `Até ${noFeeInstall}x de ${formatCurrency(Math.round(cardTotalFor(noFeeInstall) / noFeeInstall))} sem juros`
                        : `Qualquer bandeira · até ${maxInstall}x`}
                    </p>
                  </div>
                </div>
              </button>

              {payMethod === 'credit' && (
                <div className="flex flex-col gap-4 px-4 pb-5 sm:pl-13">
                  {/* Lembra quanto o PIX economiza, sem tomar a tela. */}
                  {pixSaves > 0 && (
                    <p className="text-[12px] leading-snug text-mid">
                      No PIX sai por{' '}
                      <strong className="tabular-nums font-semibold text-ink">{formatCurrency(pixTotal)}</strong> (
                      <span className="tabular-nums">{formatCurrency(pixSaves)}</span> a menos).{' '}
                      <button
                        type="button"
                        onClick={() => setPayMethod('pix')}
                        className="font-semibold text-emerald-700 underline decoration-emerald-700/30 underline-offset-2 transition-colors hover:decoration-emerald-700 dark:text-emerald-400"
                      >
                        Pagar com PIX
                      </button>
                    </p>
                  )}

                  {/* Parcelas antes do cartão: mudar as parcelas muda o valor
                                do token e refaz o formulário (o cartão digitado se perderia). */}
                  {maxInstall > 1 &&
                    (() => {
                      const feeN = jurosFor(installments);
                      return (
                        <div>
                          <p id="installments-label" className="mb-1.5 text-[12px] font-semibold text-mid">
                            Parcelas
                          </p>
                          <div
                            role="radiogroup"
                            aria-labelledby="installments-label"
                            className="grid grid-cols-2 gap-2"
                          >
                            {Array.from({ length: maxInstall }, (_, i) => i + 1).map(n => {
                              const totalN = cardTotalFor(n);
                              const hasInterest = jurosFor(n) > 0;
                              const selected = installments === n;
                              return (
                                <button
                                  key={n}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  onClick={() => setInstall(n)}
                                  className={`border flex min-h-14 flex-col justify-center rounded-xl px-3 py-2 text-left transition-colors ${selected ? 'border-ink bg-warm/70 ring-1 ring-ink' : 'border-mist bg-white hover:border-mist-d hover:bg-warm/40 dark:bg-paper'}`}
                                >
                                  <span className="tabular-nums text-[14px] leading-tight font-semibold whitespace-nowrap text-ink">
                                    {n}x <span className="hidden font-normal text-mid sm:inline">de </span>
                                    {formatCurrency(Math.round(totalN / n))}
                                  </span>
                                  <span
                                    className={`tabular-nums mt-0.5 text-[11.5px] leading-tight ${hasInterest ? 'text-faint' : 'font-medium text-emerald-700 dark:text-emerald-400'}`}
                                  >
                                    {n === 1
                                      ? 'à vista'
                                      : hasInterest
                                        ? `total ${formatCurrency(totalN)}`
                                        : 'sem juros'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          <p className="tabular-nums mt-1.5 text-[11px] leading-relaxed text-faint">
                            {installments > 1 &&
                              (feeN > 0 ? (
                                <>
                                  Total {formatCurrency(creditTotal)} · juros de {formatCurrency(feeN)} (
                                  {rateLabel(installments)}).{' '}
                                </>
                              ) : (
                                <>Total {formatCurrency(creditTotal)}, sem juros. </>
                              ))}
                            {cardFeeCents > 0 && 'No cartão o total inclui a taxa da operadora; no PIX não tem.'}
                          </p>
                        </div>
                      );
                    })()}

                  {savedCards.length > 0 && (
                    <div>
                      <p id="saved-cards-label" className="mb-1.5 text-[12px] font-semibold text-mid">
                        Pagar com
                      </p>
                      <div
                        role="radiogroup"
                        aria-labelledby="saved-cards-label"
                        className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-paper"
                      >
                        {[...savedCards.map(c => ({ id: c.id, card: c })), { id: 'new', card: null }].map(
                          ({ id, card }) => {
                            const selected = cardChoice === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => {
                                  cardTouchedRef.current = true;
                                  setCardChoice(id);
                                }}
                                className={`flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors ${selected ? 'bg-warm/70' : 'hover:bg-warm/40'}`}
                              >
                                <span
                                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-ink' : 'border-faint-l'}`}
                                >
                                  {selected && (
                                    <span className="h-2 w-2 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                                  )}
                                </span>
                                {card ? (
                                  <>
                                    <BrandMark brand={card.brand} />
                                    <span className="min-w-0 flex-1">
                                      <span className="tabular-nums block text-[14px] font-semibold text-ink">
                                        {brandName(card.brand)} •••• {card.lastFour}
                                      </span>
                                      {card.label && (
                                        <span className="block truncate text-[12px] text-faint">{card.label}</span>
                                      )}
                                    </span>
                                    {card.isDefault && (
                                      <span className="shrink-0 rounded-full bg-mist/70 px-2 py-0.5 text-[10px] font-semibold text-mid">
                                        Padrão
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="border inline-flex h-6 w-9 shrink-0 items-center justify-center rounded-[5px] border-dashed border-mist-d text-[14px] leading-none text-mid"
                                    >
                                      +
                                    </span>
                                    <span className="flex-1 text-[14px] font-semibold text-ink">Usar outro cartão</span>
                                  </>
                                )}
                              </button>
                            );
                          },
                        )}
                      </div>
                      {savedChosen && (
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
                          <IconLock size={11} strokeWidth={2.2} strokeLinejoin="miter" className="shrink-0" />
                          <span>
                            Cobrado no cartão salvo, sem digitar de novo.{' '}
                            <Link href="/conta/cartoes" className="underline underline-offset-2 hover:text-ink">
                              Gerenciar cartões
                            </Link>
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Sem o formulário do cartão aqui: o pagar abre outra página.
                      Antes não havia aviso e o "Redirecionando…" pegava de surpresa. */}
                  {!savedChosen && !cardKey && (
                    <p className="flex items-start gap-1.5 text-[12px] leading-snug text-mid">
                      <IconLock size={12} strokeWidth={2.2} strokeLinejoin="miter" className="mt-0.5 shrink-0" />
                      <span>
                        Os dados do cartão você digita na próxima tela, numa página de pagamento segura. Aprovado, você
                        volta para o seu pedido aqui na loja.
                      </span>
                    </p>
                  )}

                  {!savedChosen && cardKey && creditTotal >= 100 && (
                    <div>
                      <p className="mb-1.5 text-[12px] font-semibold text-mid">
                        {savedCards.length > 0 ? 'Dados do novo cartão' : 'Dados do cartão'}
                      </p>
                      <div className="border border-mist bg-white rounded-2xl p-4 shadow-[0_1px_2px_rgb(0_0_0/0.03)] dark:bg-paper">
                        <CardFields
                          ref={cardRef}
                          publicKey={cardKey}
                          amountCents={creditTotal}
                          onReadyChange={setCardCanPay}
                          onUnavailable={() => setCardKey(null)}
                        />
                      </div>
                      {!isGuest && (
                        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-ink">
                          <Checkbox
                            checked={saveCard}
                            onChange={e => setSaveCard(e.target.checked)}
                            className="mt-px"
                          />
                          <span>
                            Salvar este cartão para as próximas compras
                            <span className="mt-0.5 block text-[11px] text-faint">
                              Guardado com criptografia; a Mikma não vê o número do cartão. Você remove quando quiser em
                              Minha conta.
                            </span>
                          </span>
                        </label>
                      )}
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
                        <IconLock size={11} strokeWidth={2.2} strokeLinejoin="miter" className="shrink-0" />
                        Pagamento seguro e criptografado. Os dados do cartão não passam pela Mikma.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
