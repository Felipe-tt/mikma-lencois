'use client';

import { loadFirestore } from '@/lib/firebase/lazyDb';

import { AddedModal } from './buy-box/AddedModal';
import type { BuyBoxModel } from './buy-box/buyBoxModel';
import type { Props } from './buy-box/buyBoxShared';
import { BuyButtons } from './buy-box/BuyButtons';
import { BuyPrice } from './buy-box/BuyPrice';
import { useBuyState } from './buy-box/buyState';
import { useGuestPurchase } from './buy-box/guestPurchase';
import { MobileBuyBar } from './buy-box/MobileBuyBar';
import { usePurchase } from './buy-box/purchase';
import { QuantityPicker } from './buy-box/QuantityPicker';
import { useShippingEstimate } from './buy-box/shippingEstimate';
import { ShippingEstimateBox } from './buy-box/ShippingEstimateBox';
import { StockStatus } from './buy-box/StockStatus';
import { TrustList } from './buy-box/TrustList';
import { VariantPicker } from './buy-box/VariantPicker';

const warmCart = () => void loadFirestore().catch(() => {});

export function BuyBox(props: Props) {
  const state = useBuyState(props);
  const guest = useGuestPurchase(state);
  const purchase = usePurchase({ ...state, ...guest });
  const shipping = useShippingEstimate({ ...state, ...purchase });
  const f: BuyBoxModel = { ...state, ...guest, ...purchase, ...shipping };
  const { product } = props;

  if (product.variants.length === 0) {
    return <p className="text-[13px] text-faint">Nenhuma variação cadastrada para este produto.</p>;
  }

  return (
    <>
      {/* ── Buy box: cartão único, estilo Amazon/ML, com tudo que decide a compra ── */}
      {/* Escolheu tamanho ou quantidade: o SDK do banco já vem, antes do
          "Adicionar". No clique, não no toque: rolar a página não baixa nada. */}
      <div
        onClickCapture={warmCart}
        className="flex flex-col gap-5 md:rounded-2xl md:border md:border-mist md:bg-paper md:p-7"
      >
        <BuyPrice f={f} />

        <StockStatus f={f} />

        <VariantPicker f={f} />

        <QuantityPicker f={f} />

        <BuyButtons f={f} />

        <TrustList f={f} />

        <ShippingEstimateBox f={f} />
      </div>

      <MobileBuyBar f={f} />

      <AddedModal f={f} />
    </>
  );
}
