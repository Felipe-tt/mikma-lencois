import type { PublicCardFees } from '@/lib/payments/gatewayFees';
import { computePixDiscountCents, interestFreeHint } from '@/lib/payments/orderPricing';
import { formatCurrency } from '@/lib/utils/format';

// Como dá para pagar, logo abaixo do total: o preço no PIX (com o desconto,
// quando o pedido chega no mínimo) e o parcelamento sem juros no cartão. Mesma
// regra do checkout: cartão a partir de R$ 100, parcela mínima de R$ 100,
// até 8x, sem juros até 3x (lib/payments/orderPricing).
export function PaymentHint({
  total,
  subtotal,
  discount,
  pixRule,
  cardFees,
  cardMin,
}: {
  total: number;
  subtotal: number;
  discount: number;
  pixRule: { thresholdCents: number; pct: number } | null;
  cardFees: PublicCardFees;
  cardMin: number;
}) {
  // Mesma conta do pagamento: com o cupom, o PIX nunca abate o frete.
  const pixOff =
    pixRule && pixRule.pct > 0
      ? computePixDiscountCents(
          subtotal,
          { pixDiscountThresholdCents: pixRule.thresholdCents, pixDiscountPct: pixRule.pct },
          discount,
        )
      : 0;
  const pixPrice = pixOff > 0 ? total - pixOff : null;
  const hint = interestFreeHint(total, cardFees);
  // Abaixo do mínimo do cartão o checkout não oferece cartão: nada de parcela.
  const { n: noFee, perCents, totalCents: cardTotal } = total >= cardMin ? hint : { ...hint, n: 1 };
  // À vista no cartão com taxa: a página do produto mostrou esse valor como
  // preço cheio; sem a linha, o carrinho parecia mais barato que o produto e
  // o valor "subia" só ao escolher cartão no checkout.
  const cardUpfront = total >= cardMin && noFee < 2 && cardTotal > total;
  // Cartão sai mais caro que o total (taxa): o total é o preço no PIX, e a
  // linha diz isso. Antes só aparecia o cartão, e quem olhava não sabia a
  // que forma de pagamento o total se referia.
  const cardCostsMore = cardUpfront || (noFee >= 2 && cardTotal > total);
  // Abaixo do mínimo o checkout só aceita PIX: avisa aqui, antes do pagamento.
  const pixOnly = total > 0 && total < cardMin;
  if (!pixPrice && noFee < 2 && !cardUpfront && !pixOnly) return null;
  return (
    <ul className="-mt-1 flex flex-col gap-1.5 px-5 pb-4 text-[12.5px]">
      {pixPrice != null ? (
        <li className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
          <span>No PIX, com {pixRule!.pct}% de desconto</span>
          <span className="tabular-nums font-semibold">{formatCurrency(pixPrice)}</span>
        </li>
      ) : (
        (cardCostsMore || pixOnly) && (
          <li className="flex justify-between gap-3 text-mid">
            <span>No PIX</span>
            <span className="tabular-nums">{formatCurrency(total)}</span>
          </li>
        )
      )}
      {pixOnly && <li className="text-faint">Cartão a partir de {formatCurrency(cardMin)} em compras.</li>}
      {cardUpfront && (
        <li className="flex justify-between gap-3 text-mid">
          <span>No cartão, à vista</span>
          <span className="tabular-nums">{formatCurrency(cardTotal)}</span>
        </li>
      )}
      {noFee >= 2 && (
        <li className="flex justify-between gap-3 text-mid">
          <span>No cartão</span>
          <span className="tabular-nums text-right">
            até {noFee}x de {formatCurrency(perCents)} sem juros
            {cardTotal > total && (
              <span className="block text-[11.5px] text-faint">total {formatCurrency(cardTotal)}</span>
            )}
          </span>
        </li>
      )}
    </ul>
  );
}
