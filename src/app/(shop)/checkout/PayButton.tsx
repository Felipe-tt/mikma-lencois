import { useEffect, useState } from 'react';

import { ReservedUnitsNotice } from '@/components/cart/ReservedUnitsNotice';
import { WhatsAppInline } from '@/components/contact/WhatsApp';
import { IconCard, IconLock } from '@/components/ui/Icon';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Botão de pagar com os selos de confiança ao lado.
export function PayButton({ f }: { f: CheckoutModel }) {
  const {
    submitting,
    pausedNotice,
    unitLimit,
    payMethod,
    cardKey,
    cardCanPay,
    selectedShipping,
    savedChosen,
    total,
    totalItems,
  } = f;
  // Rede lenta: depois de alguns segundos girando, diz que ainda está
  // indo e que é para ficar na página (antes só o spinner, sem fim à vista).
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!submitting) return;
    const t = setTimeout(() => setSlow(true), 10_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [submitting]);
  return (
    <>
      {/* CTA, Trust signals adjacent */}
      <div className="flex flex-col gap-3">
        {/* Trust inline, 18% higher completion rate (Baymard) */}
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-faint">
          <span>PIX confirmado em segundos</span>
          <span>Envio com rastreio</span>
          <WhatsAppInline
            label="Precisa de ajuda?"
            className="text-[11px] text-faint"
            message="Olá! Estou finalizando uma compra no site da Mikma e preciso de ajuda."
          />
        </div>

        {pausedNotice && (
          <div role="status" className="border border-mist rounded-2xl bg-warm/60 px-4 py-3.5">
            <p className="text-[13px] font-semibold text-ink">Compras pausadas no momento</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-mid">{pausedNotice}</p>
          </div>
        )}
        <ReservedUnitsNotice units={totalItems} limit={unitLimit} />
        <button
          type="submit"
          disabled={
            !!pausedNotice ||
            (unitLimit > 0 && totalItems > unitLimit) ||
            submitting ||
            !selectedShipping ||
            (payMethod === 'credit' && !savedChosen && !!cardKey && !cardCanPay)
          }
          aria-busy={submitting || undefined}
          className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-ink text-[15px] font-bold tracking-[0.03em] text-paper transition-[background-color,opacity,scale] duration-200 hover:bg-mid active:scale-[0.99] ${submitting ? 'cursor-wait' : 'disabled:cursor-not-allowed disabled:opacity-50'}`}
        >
          {submitting ? (
            <>
              <span className="spinner mr-1" />
              {payMethod === 'credit'
                ? cardKey || savedChosen
                  ? 'Processando pagamento…'
                  : 'Redirecionando…'
                : 'Gerando PIX…'}
            </>
          ) : selectedShipping ? (
            payMethod === 'credit' && !savedChosen && cardKey && !cardCanPay ? (
              'Preencha os dados do cartão'
            ) : payMethod === 'credit' ? (
              <>
                <IconCard strokeWidth={2.5} strokeLinejoin="miter" className="opacity-80" />
                Pagar {formatCurrency(total)} com cartão
              </>
            ) : (
              <>
                <IconLock strokeWidth={2.5} strokeLinejoin="miter" className="opacity-80" />
                Pagar {formatCurrency(total)} com PIX
              </>
            )
          ) : (
            'Selecione a entrega para continuar'
          )}
        </button>
        <p role="status" className="text-center text-[12.5px] leading-relaxed text-mid empty:-mt-3">
          {submitting && slow ? 'A conexão está lenta. Fique nesta página, ainda estamos terminando.' : ''}
        </p>
      </div>
    </>
  );
}
