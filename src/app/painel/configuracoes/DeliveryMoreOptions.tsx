import type React from 'react';

import { Row, Toggle, Num } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconBox, IconShield } from '@/components/ui/Icon';
import { DEFAULT_MAX_RESERVED_UNITS, MAX_RESERVED_UNITS_CAP, maxReservedUnits } from '@/lib/orders/reservedUnits';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { formatCurrency } from '@/lib/utils/format';

import { MoreOptions } from './MoreOptions';
import type { SetSetting, ShippingLedger } from './settingsForm';

export interface DeliveryMoreOptionsProps {
  settings: StoreSettings;
  set: SetSetting;
  isAdmin: boolean;
  soAdmin: React.ReactNode;
  shippingLedger: ShippingLedger | null;
  recalculando: boolean;
  recalcularCaixa: () => void;
  abacateTestKey: boolean | null;
}

// "Mais opções" da aba Entrega: teto do frete grátis, Uber, modos de teste
// e peças reservadas.
export function DeliveryMoreOptions({
  settings,
  set,
  isAdmin,
  soAdmin,
  shippingLedger,
  recalculando,
  recalcularCaixa,
  abacateTestKey,
}: DeliveryMoreOptionsProps) {
  return (
    <MoreOptions desc="Teste de pagamento, Uber, limite do frete grátis. Quase nunca precisa mexer.">
      <Card
        variant="painel"
        icon={IconShield}
        title="Limite de prejuízo do frete grátis"
        desc="Se o frete grátis começar a dar muito prejuízo, o site desliga ele sozinho"
      >
        {soAdmin}
        <Num
          label="Prejuízo máximo tolerado (R$)"
          reais
          value={settings.freeShippingMaxLossCents / 100}
          onChange={v => set('freeShippingMaxLossCents', Math.round(v * 100))}
          hint={
            settings.freeShippingMaxLossCents === 0
              ? 'Digite 0 pra desativar o teto (frete grátis sempre vale, sem limite)'
              : `Se o "caixa de frete" acumular ${formatCurrency(settings.freeShippingMaxLossCents)} de prejuízo, o frete grátis é desligado sozinho até o saldo se recuperar. A oferta some do site junto (barra do carrinho e faixa de aviso que fala de grátis), para o site nunca prometer o que não vai cobrar.`
          }
          min={0}
        />
        {shippingLedger && (
          <div className="mt-3 flex items-center justify-between rounded-lg bg-warm px-4 py-3">
            <div>
              <p className="text-[15px] font-semibold text-mid sm:text-[13px]">Saldo do frete hoje</p>
              <p className="mt-0.5 text-[15px] text-mid sm:text-[12px]">
                Cobrado dos clientes: {formatCurrency(shippingLedger.collectedCents)} · Gasto real:{' '}
                {formatCurrency(shippingLedger.spentCents)}
              </p>
            </div>
            <div className="text-right">
              <p className={`text-[18px] font-bold ${shippingLedger.balanceCents < 0 ? 'text-red-600' : 'text-ink'}`}>
                {formatCurrency(shippingLedger.balanceCents)}
              </p>
              <button
                type="button"
                onClick={recalcularCaixa}
                disabled={recalculando}
                className="text-[15px] font-semibold text-clay underline underline-offset-2 disabled:opacity-50 sm:text-[13px]"
              >
                {recalculando ? 'Recalculando...' : 'Recalcular'}
              </button>
            </div>
          </div>
        )}
        {shippingLedger &&
          settings.freeShippingThresholdCents > 0 &&
          settings.freeShippingMaxLossCents > 0 &&
          shippingLedger.balanceCents <= -settings.freeShippingMaxLossCents && (
            <p
              role="status"
              className="border mt-2 rounded-xl border-red-200 bg-red-50 px-3.5 py-2.5 text-[15px] leading-snug text-red-700 sm:text-[13px]"
            >
              Frete grátis desligado agora: o prejuízo do caixa chegou no teto. O site já não anuncia frete grátis. Para
              voltar, aumente o teto ou espere o saldo se recuperar.
            </p>
          )}
      </Card>

      <Card
        variant="painel"
        icon={IconShield}
        title="Regras da entrega pela Uber"
        desc="O que o entregador precisa fazer ao entregar. Vale para as próximas corridas."
      >
        <Toggle
          label="Código na entrega (PIN)"
          checked={!!settings.uberPinEnabled}
          onChange={v => set('uberPinEnabled', v)}
          hint="O cliente vê um código de 4 números no pedido e no e-mail de saída para entrega. O entregador só conclui a entrega com ele."
        />
        {settings.uberPinEnabled && (
          <Num
            label="Pedir o código a partir de (R$)"
            reais
            value={(settings.uberPinMinCents ?? 0) / 100}
            onChange={v => set('uberPinMinCents', Math.round(v * 100))}
            hint="Valor dos itens do pedido. Use 0 para pedir em todas as entregas."
            min={0}
            step={10}
          />
        )}
        <Toggle
          label="Foto obrigatória na entrega"
          checked={!!settings.uberPictureRequired}
          onChange={v => set('uberPictureRequired', v)}
          hint="O entregador fotografa o pacote entregue. A foto fica no pedido como prova e o cliente vê no site."
        />
        <Toggle
          label="Assinatura de quem recebe"
          checked={!!settings.uberSignatureRequired}
          onChange={v => set('uberSignatureRequired', v)}
          hint="Nome e assinatura no app do entregador. Fica no pedido como prova."
        />
        <div>
          <label
            htmlFor="uber-undeliverable"
            className="mb-1.5 block text-[15px] font-semibold text-mid sm:text-[13px]"
          >
            Se não tiver ninguém em casa
          </label>
          <select
            id="uber-undeliverable"
            className="panel-input"
            value={settings.uberUndeliverableAction === 'leave_at_door' ? 'leave_at_door' : 'return'}
            onChange={e =>
              set('uberUndeliverableAction', e.target.value === 'leave_at_door' ? 'leave_at_door' : 'return')
            }
          >
            <option value="return">Voltar para a loja (padrão da Uber)</option>
            <option value="leave_at_door">Deixar na porta, com foto</option>
          </select>
          <p className="mt-1.5 text-[15px] leading-relaxed text-faint sm:text-[13px]">
            Deixar na porta não combina com código nem assinatura: quando um dos dois vale para o pedido, o pacote volta
            para a loja.
          </p>
        </div>
      </Card>

      <Card
        variant="painel"
        icon={IconShield}
        title="Diferença de preço da Uber"
        desc="Na hora de chamar o motoboy, a Uber refaz o preço. Se subir mais que isso, o site pede sua confirmação antes"
      >
        {soAdmin}
        <Row>
          <Num
            label="Margem fixa (R$)"
            reais
            value={settings.uberOverspendMarginCents / 100}
            onChange={v => set('uberOverspendMarginCents', Math.round(v * 100))}
            hint="Diferença em reais tolerada sem confirmação"
            min={0}
            step={0.5}
          />
          <Num
            label="Margem percentual (%)"
            value={settings.uberOverspendMarginPct}
            onChange={v => set('uberOverspendMarginPct', v)}
            hint="Diferença em % do frete cobrado, tolerada sem confirmação"
            min={0}
            max={100}
            step={1}
          />
        </Row>
        <p className="mt-2 text-[15px] leading-relaxed text-faint sm:text-[13px]">
          Vale o maior dos dois. Exemplo: frete cobrado R$ 13, margem fixa R$ 5 e margem de 20% (R$ 2,60). Até R$ 18 o
          site chama sem perguntar, porque R$ 5 é mais que R$ 2,60.
        </p>
      </Card>

      <Card
        variant="painel"
        icon={IconBox}
        title="Teste das entregas da Uber"
        desc="Só para testar o site. Ligado, nenhum motoboy é chamado de verdade"
      >
        {soAdmin}
        <Toggle
          label="Fazer entregas de teste"
          checked={!!settings.uberDirectSandboxMode}
          onChange={v => set('uberDirectSandboxMode', v)}
          confirmOn={{
            message: 'Ligar as entregas de teste?',
            detail:
              'Depois de salvar, nenhum motoboy da Uber é chamado de verdade, nem para pedidos de clientes. Só ligue para testar o site.',
            confirmLabel: 'Ligar o teste',
          }}
          hint="Ligado: o site mostra o preço do motoboy normalmente, mas nenhum motoboy é chamado e nada é cobrado. Desligado: as entregas são de verdade."
          warn="Teste ligado: nenhuma entrega sai de verdade, e o cliente não fica sabendo. Desligue antes de vender."
        />
      </Card>

      <Card
        variant="painel"
        icon={IconBox}
        title="Teste dos pagamentos"
        desc="Só para testar o site. Ligado, nenhum PIX ou cartão é cobrado de verdade"
      >
        {soAdmin}
        {abacateTestKey === false && (
          <div className="border mb-2.5 rounded-md border-amber-200 bg-amber-50 px-3 py-2 text-[15px] leading-snug text-amber-800 sm:text-[13px] dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <p>
              O teste de pagamento ainda não está pronto, por isso o botão fica desligado. Peça para quem cuida do site
              preparar.
            </p>
            <details className="mt-1">
              <summary className="cursor-pointer underline underline-offset-2">
                Detalhes para quem cuida do site
              </summary>
              <p className="mt-1">
                A chave de teste (Dev Mode) da AbacatePay não chegou ao servidor. Rode a automação &ldquo;Infra ·
                manutenção do Google Cloud&rdquo; no GitHub com &ldquo;Copiar a chave de teste da AbacatePay&rdquo;
                marcado.
              </p>
            </details>
          </div>
        )}
        <Toggle
          label="Fazer pagamentos de teste"
          disabled={abacateTestKey === false && !settings.abacatePaySandboxMode}
          checked={!!settings.abacatePaySandboxMode}
          onChange={v => set('abacatePaySandboxMode', v)}
          confirmOn={{
            message: 'Ligar os pagamentos de teste?',
            detail:
              'Depois de salvar, nenhum PIX ou cartão cobra de verdade, nem de clientes. Só ligue para testar o site e desligue antes de vender.',
            confirmLabel: 'Ligar o teste',
          }}
          hint="Ligado: o PIX e o cartão gerados são de mentira e ninguém é cobrado. No pedido aparece um botão para marcar como pago na hora, só para testar. Desligado: pagamentos de verdade."
          warn="Teste ligado: os PIX e cartões gerados não cobram nada de verdade. Desligue antes de vender."
        />
      </Card>

      {/* Segurança do estoque: só o admin grava (firestore.rules). */}
      {isAdmin && (
        <Card
          variant="painel"
          icon={IconShield}
          title="Peças reservadas por cliente"
          desc="Pedido não pago segura o estoque até pagar ou vencer. Este teto impede que um cliente trave a loja sem pagar"
        >
          <Num
            label="Máximo de peças em pedidos não pagos"
            value={settings.maxReservedUnitsPerCustomer ?? DEFAULT_MAX_RESERVED_UNITS}
            onChange={v =>
              set('maxReservedUnitsPerCustomer', Math.min(MAX_RESERVED_UNITS_CAP, Math.max(1, Math.round(v))))
            }
            min={1}
            max={MAX_RESERVED_UNITS_CAP}
            hint={`Cada cliente (conta e CPF) pode ter até ${maxReservedUnits(settings.maxReservedUnitsPerCustomer)} peças somando os pedidos aguardando pagamento. Compra maior: pelo WhatsApp. O limite aparece no carrinho e nos Termos.`}
          />
        </Card>
      )}
    </MoreOptions>
  );
}
