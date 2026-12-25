import React from 'react';

import { NfeCertificate } from '@/components/painel/NfeCertificate';
import { NfeContabilidade } from '@/components/painel/NfeContabilidade';
import { Row, Divider, Info, F, TA, Toggle } from '@/components/painel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconShield } from '@/components/ui/Icon';
import { NFE_DEFAULTS } from '@/lib/nfe/config';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { onlyDigits } from '@/lib/shared/masks';

import type { SetSetting } from './settingsForm';

// Aba Nota fiscal (só admin): certificado, emissão e dados fiscais.
export function FiscalTab({
  settings,
  set,
  user,
}: {
  settings: StoreSettings;
  set: SetSetting;
  user: React.ComponentProps<typeof NfeCertificate>['user'];
}) {
  return (
    <div className="flex flex-col gap-5">
      <Card
        variant="painel"
        icon={IconShield}
        title="Nota fiscal (NF-e)"
        desc="Emitida direto na SEFAZ com o certificado digital da loja, sem mensalidade. Sem certificado, nenhuma nota é gerada"
      >
        <Divider label="Certificado digital A1" />
        <NfeCertificate user={user} />
        <Divider label="Emissão" />
        <Toggle
          label="Emitir a nota automaticamente quando o pedido for pago"
          checked={!!settings.nfeAutoEmit}
          onChange={v => {
            set('nfeAutoEmit', v);
            if (v) set('nfeAutoEmitSince', new Date().toISOString());
          }}
          hint="Desligado: a nota é emitida pelo botão no pedido. Ligado: sai sozinha depois do pagamento, só para pedidos pagos a partir de agora."
        />
        <Toggle
          label="Usar ambiente de homologação (teste, sem valor fiscal)"
          checked={(settings.nfeEnvironment ?? NFE_DEFAULTS.environment) === 'homologacao'}
          onChange={v => set('nfeEnvironment', v ? 'homologacao' : 'producao')}
          hint="Com a emissão automática ligada, as notas vão para homologação enquanto isto estiver ligado. No pedido sempre dá para emitir uma nota de teste à parte."
          warn="HOMOLOGAÇÃO: as notas automáticas não têm valor fiscal. Desligue para emitir de verdade."
        />
        <Divider label="Empresa (o endereço vem dos dados da loja)" />
        <Row>
          <F
            label="CNPJ"
            value={settings.nfeCnpj ?? settings.storeCnpj ?? NFE_DEFAULTS.cnpj}
            onChange={v => set('nfeCnpj', v)}
            inputMode="numeric"
            maxLength={18}
          />
          <F
            label="Inscrição estadual"
            value={settings.nfeIe ?? ''}
            onChange={v => set('nfeIe', v)}
            inputMode="numeric"
            maxLength={20}
            hint="Obrigatória na nota"
          />
        </Row>
        <F
          label="Razão social"
          value={settings.nfeRazaoSocial ?? ''}
          onChange={v => set('nfeRazaoSocial', v)}
          maxLength={60}
          hint="Como está no cartão CNPJ"
        />
        <Row>
          <F
            label="Regime (CRT)"
            value={String(settings.nfeCrt ?? NFE_DEFAULTS.crt)}
            onChange={v => set('nfeCrt', Number(onlyDigits(v)) || 1)}
            inputMode="numeric"
            maxLength={1}
            hint="1 = Simples Nacional, 4 = MEI (o site só emite nesses dois)"
          />
          <F
            label="Código IBGE do município"
            value={settings.nfeCodMunicipio ?? NFE_DEFAULTS.codMunicipio}
            onChange={v => set('nfeCodMunicipio', v)}
            inputMode="numeric"
            maxLength={7}
            hint="Blumenau = 4202404"
          />
        </Row>
        <Row>
          <F
            label="Série"
            value={String(settings.nfeSerie ?? NFE_DEFAULTS.serie)}
            onChange={v => set('nfeSerie', Number(onlyDigits(v)) || 1)}
            inputMode="numeric"
            maxLength={3}
            hint="Só do site: nunca a mesma série de outro sistema que emite nota pela empresa"
          />
          <F
            label="Próximo número da nota"
            value={String(settings.nfeProximoNumero ?? NFE_DEFAULTS.proximoNumero)}
            onChange={v => set('nfeProximoNumero', Number(onlyDigits(v)) || 1)}
            inputMode="numeric"
            maxLength={9}
            hint="Nesta série. Se ela já teve notas, continue da última + 1"
          />
        </Row>
        <Divider label="Dados fiscais (confirme com a contabilidade)" />
        <Row>
          <F
            label="NCM"
            value={settings.nfeNcm ?? NFE_DEFAULTS.ncm}
            onChange={v => set('nfeNcm', v)}
            inputMode="numeric"
            maxLength={10}
            hint="6302.10.00 = roupa de cama de malha"
          />
          <F
            label="CSOSN (ICMS)"
            value={settings.nfeCsosn ?? NFE_DEFAULTS.csosn}
            onChange={v => set('nfeCsosn', v)}
            inputMode="numeric"
            maxLength={3}
            hint="102 = Simples Nacional sem crédito"
          />
        </Row>
        <Row>
          <F
            label="CST PIS/COFINS"
            value={settings.nfePisCofinsCst ?? NFE_DEFAULTS.pisCofinsCst}
            onChange={v => set('nfePisCofinsCst', v)}
            inputMode="numeric"
            maxLength={2}
          />
          <F
            label="Natureza da operação"
            value={settings.nfeNaturezaOperacao ?? NFE_DEFAULTS.naturezaOperacao}
            onChange={v => set('nfeNaturezaOperacao', v)}
            maxLength={60}
          />
        </Row>
        <Row>
          <F
            label="CFOP dentro do estado"
            value={settings.nfeCfopInterno ?? NFE_DEFAULTS.cfopInterno}
            onChange={v => set('nfeCfopInterno', v)}
            inputMode="numeric"
            maxLength={4}
            hint="5101 = venda de produção própria"
          />
          <F
            label="CFOP para outros estados"
            value={settings.nfeCfopInterestadual ?? NFE_DEFAULTS.cfopInterestadual}
            onChange={v => set('nfeCfopInterestadual', v)}
            inputMode="numeric"
            maxLength={4}
            hint="6107 = produção própria para pessoa física de outro estado"
          />
        </Row>
        <TA
          label="Informações adicionais"
          value={settings.nfeInfoAdicional ?? NFE_DEFAULTS.infoAdicional}
          onChange={v => set('nfeInfoAdicional', v)}
          rows={2}
        />
        <F
          label="Tributos aproximados (%), Lei 12.741"
          value={settings.nfeTributosAprox ?? ''}
          onChange={v => set('nfeTributosAprox', v)}
          inputMode="decimal"
          maxLength={7}
          placeholder="9,5"
          hint="Opcional. Vazio = a nota não mostra. Use o percentual que a contabilidade passar"
        />
        <Info>
          O responsável técnico da nota (obrigatório em SC) é contato@mikma.com.br, com o telefone da aba Minha loja:
          sem telefone a nota não sai.
        </Info>
        <Divider label="Reforma tributária: IBS e CBS do Simples" />
        <Info>
          A partir do início, toda nota leva o IBS e a CBS do Simples com as alíquotas efetivas abaixo. Elas mudam todo
          mês com o faturamento: cadastre o e-mail da contabilidade e ela mesma atualiza pelo link mensal. Sem nenhuma
          alíquota, as notas não saem depois do início.
        </Info>
        <NfeContabilidade user={user} />
        <Row>
          <F
            label="Início na nota"
            type="date"
            value={settings.nfeRtcInicio || NFE_DEFAULTS.rtcInicio}
            onChange={v => set('nfeRtcInicio', v)}
            hint="Padrão: 01/03/2027, quando o Simples passa a informar o IBS e a CBS na nota"
          />
          <F
            label="Atividade do Simples (cAtivSN)"
            value={settings.nfeCAtivSN ?? NFE_DEFAULTS.cAtivSN}
            onChange={v => set('nfeCAtivSN', v)}
            inputMode="numeric"
            maxLength={2}
            hint="01 = revenda ou venda do que a empresa fabrica (Anexo I)"
          />
        </Row>
        <Row>
          <F
            label="Alíquota efetiva do IBS (%)"
            value={settings.nfePIBSSN ?? ''}
            onChange={v => set('nfePIBSSN', v)}
            inputMode="decimal"
            maxLength={7}
            placeholder="0,1234"
            hint="Da contabilidade, até 4 casas. 0 se não houver"
          />
          <F
            label="Alíquota efetiva da CBS (%)"
            value={settings.nfePCBSSN ?? ''}
            onChange={v => set('nfePCBSSN', v)}
            inputMode="decimal"
            maxLength={7}
            placeholder="1,2345"
            hint="Da contabilidade, até 4 casas"
          />
        </Row>
        <Row>
          <F
            label="CST do IBS e da CBS"
            value={settings.nfeRtcCst ?? NFE_DEFAULTS.rtcCst}
            onChange={v => set('nfeRtcCst', v)}
            inputMode="numeric"
            maxLength={3}
            hint="000 = tributação integral"
          />
          <F
            label="Classificação tributária (cClassTrib)"
            value={settings.nfeRtcClassTrib ?? NFE_DEFAULTS.rtcClassTrib}
            onChange={v => set('nfeRtcClassTrib', v)}
            inputMode="numeric"
            maxLength={6}
            hint="000001 = tributação integral"
          />
        </Row>
        <Divider label="Nota de devolução (confirme com a contabilidade)" />
        <Row>
          <F
            label="CFOP da devolução, dentro do estado"
            value={settings.nfeDevCfopInterno ?? NFE_DEFAULTS.devCfopInterno}
            onChange={v => set('nfeDevCfopInterno', v)}
            inputMode="numeric"
            maxLength={4}
            hint="1201 = devolução de venda de produção própria"
          />
          <F
            label="CFOP da devolução, outros estados"
            value={settings.nfeDevCfopInterestadual ?? NFE_DEFAULTS.devCfopInterestadual}
            onChange={v => set('nfeDevCfopInterestadual', v)}
            inputMode="numeric"
            maxLength={4}
            hint="2201 = devolução de venda de produção própria"
          />
        </Row>
        <Row>
          <F
            label="CSOSN da devolução"
            value={settings.nfeDevCsosn ?? NFE_DEFAULTS.devCsosn}
            onChange={v => set('nfeDevCsosn', v)}
            inputMode="numeric"
            maxLength={3}
            hint="900 = outros (o mais comum na devolução)"
          />
          <F
            label="Natureza da devolução"
            value={settings.nfeDevNaturezaOperacao ?? NFE_DEFAULTS.devNaturezaOperacao}
            onChange={v => set('nfeDevNaturezaOperacao', v)}
            maxLength={60}
          />
        </Row>
      </Card>
    </div>
  );
}
