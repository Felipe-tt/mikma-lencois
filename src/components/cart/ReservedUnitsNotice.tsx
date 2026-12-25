'use client';
import { WhatsAppInline } from '@/components/contact/WhatsApp';
import { nearReservedLimit } from '@/lib/orders/reservedUnits';

/**
 * Teto de peças por cliente em pedidos não pagos, dito antes da compra (CDC,
 * art. 6º, III e art. 31): aparece quando o carrinho chega perto do teto, e
 * acima dele explica o que fazer. limit 0 = ainda não carregou.
 */
export function ReservedUnitsNotice({
  units,
  limit,
  className = '',
}: {
  units: number;
  limit: number;
  className?: string;
}) {
  if (!limit || !nearReservedLimit(units, limit)) return null;
  const over = units > limit;
  return (
    <div
      role={over ? 'alert' : 'status'}
      className={`border border-mist animate-toast-in rounded-2xl bg-warm/60 px-4 py-3.5 ${className}`}
    >
      <p className="text-[13px] font-semibold text-ink">
        {over ? `Limite de ${limit} peças por cliente` : `Perto do limite de ${limit} peças por cliente`}
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-mid">
        Para manter as peças disponíveis para todos, cada cliente pode ter até {limit} peças reservadas, somando os
        pedidos ainda não pagos.{' '}
        {over
          ? `Este carrinho tem ${units}: diminua as quantidades para continuar.`
          : 'Se você já tem um pedido aguardando pagamento, ele entra na conta.'}
      </p>
      <WhatsAppInline
        label="Compra maior? Fale com a loja"
        className="mt-2"
        message="Olá! Quero fazer uma compra com muitas peças no site da Mikma."
      />
    </div>
  );
}
