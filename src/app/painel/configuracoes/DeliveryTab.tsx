import { Row, F, Num } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconBell, IconCard, IconClock, IconGift, IconReceipt, IconTruck } from '@/components/ui/Icon';
import { cardMinCents } from '@/lib/payments/orderPricing';
import { formatCurrency } from '@/lib/utils/format';

import { DeliveryMoreOptions, type DeliveryMoreOptionsProps } from './DeliveryMoreOptions';

// Aba Entrega: frete, horário de corte, PIX, cartão e origem dos pacotes.
export function DeliveryTab(props: DeliveryMoreOptionsProps) {
  const { settings, set, soAdmin } = props;
  return (
    <div className="flex flex-col gap-5">
      <Card
        variant="painel"
        icon={IconGift}
        title="Frete grátis"
        desc="Pedidos a partir desse valor não pagam frete. Use 0 para não dar frete grátis."
      >
        {soAdmin}
        <Num
          label="Valor mínimo para frete grátis (R$)"
          reais
          value={settings.freeShippingThresholdCents / 100}
          onChange={v => set('freeShippingThresholdCents', Math.round(v * 100))}
          hint={
            settings.freeShippingThresholdCents === 0
              ? 'Agora: sem frete grátis.'
              : `Agora: frete grátis em pedidos acima de ${formatCurrency(settings.freeShippingThresholdCents)}.`
          }
          min={0}
        />
      </Card>

      <Card
        variant="painel"
        icon={IconClock}
        title="Horário para enviar no mesmo dia"
        desc="Pedido pago até esse horário sai hoje. Depois dele, sai no próximo dia útil."
      >
        <F
          label="Horário de corte"
          value={settings.dispatchCutoffTime}
          onChange={v => set('dispatchCutoffTime', v)}
          type="time"
          hint={`Pedidos feitos após ${settings.dispatchCutoffTime} são enviados no próximo dia útil`}
        />
        <Num
          label="Peso médio de cada produto embalado (kg)"
          value={settings.defaultItemWeightKg}
          onChange={v => set('defaultItemWeightKg', v)}
          step={0.1}
          hint="Usado para calcular o frete, peso do lençol já dentro da embalagem"
        />
      </Card>

      <Card
        variant="painel"
        icon={IconReceipt}
        title="Desconto no PIX"
        desc="Quem paga com PIX ganha um desconto, a partir de um valor de pedido. Valor mínimo 0 deixa sem desconto."
      >
        {soAdmin}
        <Row>
          <Num
            label="Valor mínimo para desconto (R$)"
            reais
            value={(settings.pixDiscountThresholdCents ?? 0) / 100}
            onChange={v => set('pixDiscountThresholdCents', Math.round(v * 100))}
            min={0}
            hint={
              (settings.pixDiscountThresholdCents ?? 0) === 0
                ? 'Desconto PIX desativado'
                : `Ativa o desconto para pedidos acima de ${formatCurrency(settings.pixDiscountThresholdCents ?? 0)}`
            }
          />
          <Num
            label="Percentual de desconto (%)"
            value={settings.pixDiscountPct ?? 10}
            onChange={v => set('pixDiscountPct', Math.min(100, Math.max(0, v)))}
            min={0}
            max={100}
            hint={
              (settings.pixDiscountThresholdCents ?? 0) === 0
                ? undefined
                : `Cliente economiza ${settings.pixDiscountPct ?? 10}% pagando com PIX`
            }
          />
        </Row>
      </Card>

      <Card
        variant="painel"
        icon={IconCard}
        title="Pagamento no cartão"
        desc="Valor mínimo do pedido para o cliente poder pagar com cartão de crédito."
      >
        {soAdmin}
        <Num
          label="Valor mínimo para cartão (R$)"
          reais
          value={settings.creditMinOrderCents / 100}
          onChange={v => set('creditMinOrderCents', Math.round(v * 100))}
          min={0}
          hint={`Cartão aceito a partir de ${formatCurrency(cardMinCents(settings.creditMinOrderCents))} (produtos, cupom e frete). O mínimo nunca fica abaixo de R$ 100,00.`}
        />
      </Card>

      <Card
        variant="painel"
        icon={IconBell}
        title="Aviso de estoque acabando"
        desc='Com poucas peças, o site mostra "Últimas unidades" no produto.'
      >
        <Num
          label="Avisar quando restar quantas unidades?"
          value={settings.lowStockThreshold}
          onChange={v => set('lowStockThreshold', v)}
          min={0}
          hint={`O produto aparecerá como "Últimas unidades" quando restar ${settings.lowStockThreshold} ou menos`}
        />
      </Card>

      <Card
        variant="painel"
        icon={IconTruck}
        title="De onde saem os pacotes"
        desc="O CEP de onde você envia. O site usa para calcular o frete e o prazo."
      >
        <F
          label="CEP de envio"
          inputMode="numeric"
          autoComplete="postal-code"
          value={settings.originCep}
          onChange={v => set('originCep', v)}
          placeholder="89000-000"
          hint="CEP do seu estoque ou loja física"
        />
        <Num
          label="Raio de entrega rápida (km)"
          value={settings.localDeliveryRadiusKm}
          onChange={v => set('localDeliveryRadiusKm', v)}
          hint={`Pedidos dentro de ${settings.localDeliveryRadiusKm} km recebem opção de entrega em 1h`}
          min={1}
          max={100}
        />
        <Num
          label="Dias para postar o pedido"
          value={settings.handlingDays ?? 1}
          onChange={v => set('handlingDays', Math.max(0, Math.min(10, Math.round(v))))}
          hint="Dias úteis, somados ao prazo dos Correios e da Jadlog que o cliente vê. Use 0 se você posta no mesmo dia do pagamento."
          min={0}
          max={10}
        />
        <details className="border border-mist rounded-xl">
          <summary className="cursor-pointer px-3 py-3 text-[15px] text-mid select-none sm:text-[14px]">
            Localização no mapa (só mexa se souber)
          </summary>
          <div className="flex flex-col gap-3 px-3 pt-2 pb-3">
            <Row>
              <Num label="Latitude" value={settings.originLat} onChange={v => set('originLat', v)} step={0.0001} />
              <Num label="Longitude" value={settings.originLng} onChange={v => set('originLng', v)} step={0.0001} />
            </Row>
          </div>
        </details>
      </Card>

      {/* Modo de teste fica dentro de "Mais opções": o aviso fica à vista. */}
      {(settings.uberDirectSandboxMode || settings.abacatePaySandboxMode) && (
        <p
          role="status"
          className="border rounded-xl border-amber-200 bg-amber-50 px-4 py-3 text-[15px] leading-snug text-amber-900 sm:text-[14px] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {settings.abacatePaySandboxMode ? 'Pagamentos em modo de teste: nenhum valor é cobrado de verdade. ' : ''}
          {settings.uberDirectSandboxMode ? 'Entregas da Uber em modo de teste: nenhum motoboy é chamado. ' : ''}
          Para vender de verdade, abra <strong>Mais opções</strong> aqui embaixo e desligue o teste.
        </p>
      )}

      <DeliveryMoreOptions {...props} />
    </div>
  );
}
