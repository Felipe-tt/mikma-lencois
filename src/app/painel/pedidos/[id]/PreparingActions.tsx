import { CorreiosLabelCard, type PrePostingView } from '@/components/panel/CorreiosLabelCard';
import { SwapText } from '@/components/ui/SwapText';
import { formatKeepingCaret } from '@/lib/shared/maskInput';
import { plural } from '@/lib/shared/plural';
import { isCorreios, isManualDispatch, isValidTrackingCodeFor } from '@/lib/shipping/carriers';
import { formatCurrency } from '@/lib/utils/format';

import { formatDateTime } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Ação necessária: pedido pago e separação com despacho.
export function PreparingActions({ f }: { f: OrderPageModel }) {
  const {
    user,
    order,
    updating,
    trackingCode,
    setTrackingCode,
    setTrackingFromLabel,
    pasteFailed,
    setPasteFailed,
    pasted,
    setPasted,
    pastedTimer,
    dispatchError,
    advanceStatus,
    dispatchDelivery,
    pickupReady,
  } = f;
  // O alerta de desistência manda cancelar: não convida a separar nem a enviar.
  if (order.cancelRequest) return null;
  return (
    <>
      {/* ── Alerta de ação necessária ── */}
      {order.status === 'paid' && (
        <div className="animate-fade-in rounded-xl border-2 border-clay-l bg-clay-l/5 px-5 py-4">
          <p className="mb-1 text-[15px] font-bold text-ink">Próximo passo: separar as peças</p>
          <p className="mb-3 text-[15px] text-mid sm:text-[14px]">
            O pagamento caiu. Pegue as peças da lista &quot;O que separar&quot; e toque no botão quando começar. O
            cliente recebe um e-mail avisando.
          </p>
          <button
            onClick={advanceStatus}
            disabled={updating}
            aria-busy={updating || undefined}
            className="min-h-12 w-full rounded-xl bg-clay py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-clay-d active:scale-[0.98] disabled:opacity-50"
          >
            {updating ? 'Salvando…' : 'Comecei a separar o pedido'}
          </button>
        </div>
      )}

      {order.status === 'preparing' &&
        (() => {
          const shipping = (
            order as unknown as {
              selectedShipping?: { carrier?: string; label?: string; priceCents?: number; estimatedDays?: number };
            }
          ).selectedShipping;
          const carrier = shipping?.carrier ?? 'correios_pac';
          const isPickup = carrier === 'pickup';
          const readyAt = isPickup ? order.delivery?.readyAt : undefined;
          const isUberDirect = carrier === 'uber_direct';
          // Correios e Jadlog despacham manual: posta na agência e informa o
          // código de rastreio (sem compra de etiqueta automática).
          const isManualCarrier = isManualDispatch(carrier);
          const isCorreiosCarrier = isCorreios(carrier);
          const codeOk = isValidTrackingCodeFor(carrier, trackingCode);
          const CARRIER_LABELS: Record<string, string> = {
            correios_pac: 'Correios PAC',
            correios_sedex: 'Correios SEDEX',
            jadlog_package: 'Jadlog Package',
            jadlog_expresso: 'Jadlog Expresso',
            pickup: 'Retirada na loja',
            uber_direct: 'Uber Direct',
          };
          return (
            <div className="border flex animate-fade-in flex-col gap-3 rounded-xl border-ink/20 bg-ink/5 px-5 py-4">
              <p className="text-[15px] font-bold text-ink">
                {readyAt ? 'Pronto, esperando o cliente' : 'Pedido sendo separado'}
              </p>

              {/* Forma de envio escolhida pelo cliente, não editável */}
              <div className="bg-white border border-mist flex items-center justify-between rounded-xl px-4 py-3 dark:bg-warm">
                <div>
                  <p className="mb-0.5 text-[15px] text-mid sm:text-[13px]">Envio escolhido pelo cliente</p>
                  <p className="text-[15px] font-semibold text-ink">
                    {CARRIER_LABELS[carrier] ?? shipping?.label ?? carrier}
                  </p>
                  {shipping?.estimatedDays !== undefined && !isPickup && (
                    <p className="mt-0.5 text-[15px] text-mid sm:text-[13px]">
                      Prazo:{' '}
                      {shipping.estimatedDays === 0
                        ? 'no mesmo dia'
                        : plural(shipping.estimatedDays, 'dia útil', 'dias úteis')}
                    </p>
                  )}
                </div>
                {shipping?.priceCents !== undefined && (
                  <span className="text-[15px] font-bold text-ink sm:text-[14px]">
                    {shipping.priceCents === 0 ? 'Grátis' : formatCurrency(shipping.priceCents)}
                  </span>
                )}
              </div>

              {isPickup ? (
                <p className="text-[15px] text-mid sm:text-[14px]">
                  {readyAt
                    ? `Pronto desde ${formatDateTime(readyAt)}. Quando ele levar o pedido, toque em "Cliente retirou".`
                    : 'O cliente vai buscar na loja. Embalou? Toque em "Avisar que está pronto" e ele recebe um e-mail para vir buscar.'}
                </p>
              ) : isUberDirect ? (
                <p className="text-[15px] text-mid sm:text-[14px]">
                  Embalou? Toque em &quot;Chamar motoboy&quot; e a Uber manda alguém buscar o pacote. Você acompanha o
                  caminho dele aqui.
                </p>
              ) : isCorreiosCarrier ? (
                <>
                  <CorreiosLabelCard
                    orderId={order.id}
                    user={user!}
                    onCode={setTrackingFromLabel}
                    prePostagem={(order.delivery as { prePostagem?: PrePostingView } | undefined)?.prePostagem}
                  />
                  <p className="text-[15px] text-mid sm:text-[13px]">
                    Cole a etiqueta no pacote. Quando os Correios pegarem o pacote, o pedido passa para Enviado sozinho
                    e o cliente recebe o e-mail com o rastreio. Se quiser adiantar, confirme abaixo.
                  </p>
                </>
              ) : isManualCarrier ? (
                <p className="text-[15px] text-mid sm:text-[14px]">
                  Poste numa unidade da Jadlog e cole aqui o código de rastreio do comprovante pra confirmar o despacho.
                </p>
              ) : (
                <p className="text-[15px] text-mid sm:text-[14px]">
                  Forma de envio sem despacho automático. Combine a entrega com o cliente e informe o código de
                  rastreio, se houver.
                </p>
              )}

              {dispatchError && (
                <p
                  role="alert"
                  className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
                >
                  {dispatchError}
                </p>
              )}

              {!isPickup && !isUberDirect ? (
                <>
                  {/* Sem autocorreção nem maiúscula automática: o corretor do
                      celular "consertava" AA123456789BR. Colar lê a área de
                      transferência direto (o app dos Correios copia o código). */}
                  {/* Rótulo à vista: só com o exemplo dentro da caixa, a pessoa
                      não sabia o que digitar para o botão de baixo acender. */}
                  <label htmlFor="codigo-rastreio" className="-mb-1 text-[15px] font-semibold text-ink sm:text-[13px]">
                    Código de rastreio
                  </label>
                  <div className="relative">
                    <input
                      id="codigo-rastreio"
                      type="text"
                      value={trackingCode}
                      // Maiúscula sem o cursor pular para o fim ao corrigir uma letra no meio.
                      onChange={e =>
                        setTrackingCode(
                          formatKeepingCaret(
                            e.currentTarget,
                            v => v.toUpperCase().replace(/\s+/g, ''),
                            ch => !/\s/.test(ch),
                          ),
                        )
                      }
                      // Enter confirma o despacho quando o código já está certo
                      // (o teclado do celular mostra "Concluir").
                      enterKeyHint="done"
                      onKeyDown={e => {
                        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        if (codeOk && !updating) advanceStatus();
                      }}
                      placeholder={isCorreiosCarrier ? 'AA123456789BR' : 'Código de rastreio'}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={30}
                      className="border border-mist bg-white w-full rounded-xl py-3.5 pr-[6rem] pl-4 font-mono text-[15px] tracking-wide focus:border-ink focus:outline-none dark:bg-warm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const text = await navigator.clipboard.readText();
                          if (text.trim()) {
                            setTrackingCode(text.toUpperCase().replace(/\s+/g, '').slice(0, 30));
                            setPasteFailed(false);
                            setPasted(true);
                            if (pastedTimer.current) clearTimeout(pastedTimer.current);
                            pastedTimer.current = setTimeout(() => setPasted(false), 1500);
                          }
                        } catch {
                          setPasteFailed(true);
                        }
                      }}
                      className={`absolute top-1/2 right-1 h-11 -translate-y-1/2 rounded-full px-4 text-[15px] font-semibold transition-colors sm:text-[14px] ${pasted ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-warm text-ink hover:bg-mist'}`}
                    >
                      <SwapText show={pasted ? 'Colado' : 'Colar'} options={['Colar', 'Colado']} />
                    </button>
                  </div>
                  {pasteFailed && (
                    <p className="text-[15px] text-mid sm:text-[13px]">
                      Não deu para ler a área de transferência. Toque e segure no campo para colar.
                    </p>
                  )}
                  {trackingCode.trim().length > 0 && !codeOk && (
                    <p className="text-[15px] text-amber-700 sm:text-[13px] dark:text-amber-300">
                      {isCorreiosCarrier
                        ? 'Isso não parece um código dos Correios (formato esperado: AA123456789BR). Confere antes de continuar.'
                        : 'Código muito curto ou longo. Confere antes de continuar.'}
                    </p>
                  )}
                  <button
                    onClick={advanceStatus}
                    disabled={updating || !codeOk}
                    aria-busy={updating || undefined}
                    className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50"
                  >
                    {updating ? 'Salvando…' : 'Confirmar despacho'}
                  </button>
                </>
              ) : isPickup && !readyAt ? (
                <>
                  <button
                    onClick={pickupReady}
                    disabled={updating}
                    aria-busy={updating || undefined}
                    className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50"
                  >
                    {updating ? 'Salvando…' : 'Avisar que está pronto'}
                  </button>
                  <button
                    onClick={() => dispatchDelivery()}
                    disabled={updating}
                    className="border min-h-12 w-full rounded-xl border-ink/25 py-3 text-[15px] font-semibold text-ink transition-colors hover:bg-warm disabled:opacity-50"
                  >
                    Cliente já retirou
                  </button>
                </>
              ) : (
                <button
                  onClick={() => dispatchDelivery()}
                  disabled={updating}
                  aria-busy={updating || undefined}
                  className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50"
                >
                  {updating
                    ? isPickup
                      ? 'Salvando…'
                      : 'Chamando motoboy…'
                    : isPickup
                      ? 'Cliente retirou'
                      : 'Chamar motoboy'}
                </button>
              )}
            </div>
          );
        })()}
    </>
  );
}
