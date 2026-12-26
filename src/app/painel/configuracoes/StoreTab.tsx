import { BusinessHoursEditor } from '@/components/panel/BusinessHoursEditor';
import { PreviewButton } from '@/components/panel/PreviewModal';
import { HolidayHoursEditor } from '@/components/panel/settings/HolidayHoursEditor';
import { Row, Divider, F, Toggle } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconClock, IconEdit, IconGift, IconPhone, IconPin } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { parseBusinessHours, serializeBusinessHours } from '@/lib/content/businessHours';
import { isGoogleUrl } from '@/lib/content/googleProfile';
import { isValidStoreLink, normalizeStoreLink } from '@/lib/content/storeLinks';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { maskCnpj, isValidCnpj, maskPhone, isValidPhone, maskCep, isValidCep } from '@/lib/shared/masks';
import { TIME_ZONE } from '@/lib/utils/format';

import type { PreviewId, SetSetting } from './settingsForm';

// Aba Minha loja: férias, horário, Natal, dados, endereço e contato.
export function StoreTab({
  settings,
  set,
  setPreview,
}: {
  settings: StoreSettings;
  set: SetSetting;
  setPreview: (p: PreviewId) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <Card
        variant="painel"
        icon={IconClock}
        title="Pausar as vendas (férias)"
        desc="Para quando a loja não puder atender, como nas férias ou numa viagem. O site continua no ar e o cliente pode olhar os produtos, mas ninguém consegue pagar."
      >
        <Toggle
          label="Pausar as vendas agora"
          checked={!!settings.salesPaused}
          onChange={v => set('salesPaused', v)}
          confirmOn={{
            message: 'Pausar as vendas?',
            detail:
              'Depois de salvar, ninguém consegue pagar no site até você desligar de novo. O cliente continua vendo os produtos.',
            confirmLabel: 'Pausar as vendas',
          }}
          hint="Ligado: aparece um aviso no topo do site e ninguém consegue pagar. O carrinho do cliente fica guardado. Desligado: a loja vende normalmente."
          warn="As vendas estão pausadas. Lembre de desligar (e salvar) quando voltar a atender."
        />
        {settings.salesPaused && (
          <div className="mt-4 flex flex-col gap-3">
            <F
              label="Dia em que você volta (opcional)"
              type="date"
              value={settings.salesPausedUntil ?? ''}
              onChange={v => set('salesPausedUntil', v)}
              hint="O cliente vê no aviso, por exemplo: voltamos em 15/01."
            />
            <F
              label="Aviso para o cliente (opcional)"
              value={settings.salesPausedMessage ?? ''}
              onChange={v => set('salesPausedMessage', v)}
              maxLength={180}
              placeholder="No momento não estamos atendendo. Seu carrinho fica salvo para quando voltarmos."
              hint="Se deixar em branco, o site usa o texto de exemplo acima, com o dia da volta."
            />
          </div>
        )}
      </Card>

      <Card
        variant="painel"
        icon={IconClock}
        title="Horário de funcionamento"
        desc="Os dias e horas em que a loja abre. O cliente vê no site se a loja está aberta agora."
        aside={<PreviewButton onClick={() => setPreview('sobre')} />}
      >
        <BusinessHoursEditor
          value={parseBusinessHours(settings.businessHours)}
          onChange={next => set('businessHours', serializeBusinessHours(next))}
        />
        <div>
          <label htmlFor="config-fuso" className="mb-1.5 block text-[15px] font-semibold text-mid sm:text-[13px]">
            Fuso horário
          </label>
          <Select
            value={settings.businessHoursTimezone || TIME_ZONE}
            onChange={v => set('businessHoursTimezone', v)}
            triggerId="config-fuso"
            options={[
              { value: 'America/Sao_Paulo', label: 'Brasília (GMT-3), maioria do Brasil' },
              { value: 'America/Manaus', label: 'Manaus (GMT-4)' },
              { value: 'America/Rio_Branco', label: 'Acre (GMT-5)' },
              { value: 'America/Noronha', label: 'Fernando de Noronha (GMT-2)' },
            ]}
            triggerClassName="w-full border border-mist bg-white dark:bg-warm px-3 py-2.5 text-[15px] sm:text-sm focus:outline-none focus:ring-2 focus:ring-clay-l/20 rounded-xl flex items-center justify-between gap-2 cursor-pointer hover:border-ink/20 transition-[border-color,box-shadow]"
          />
        </div>
      </Card>

      <Card
        variant="painel"
        icon={IconGift}
        title="Modo Natal e fim de ano"
        desc="Deixa o site com cara de Natal: detalhes em vermelho, contagem para o Natal no topo e o banner de Natal na página inicial. Aqui também fica o horário especial das festas."
      >
        <Toggle
          label="Site com cara de Natal"
          checked={!!settings.christmasMode}
          onChange={v => set('christmasMode', v)}
          hint="Ligado: o site fica com cara de Natal para todos, assim que você salvar. Desligado: o site volta ao normal. Desligue depois das festas."
        />
        <Divider label="Horário de fim de ano" />
        <HolidayHoursEditor
          value={settings.holidayHours ?? ''}
          onChange={v => set('holidayHours', v)}
          businessHours={settings.businessHours}
          timeZone={settings.businessHoursTimezone || TIME_ZONE}
        />
      </Card>

      <Card
        variant="painel"
        icon={IconEdit}
        title="Dados da loja"
        desc="Nome, CNPJ e razão social, como aparecem no rodapé do site e na nota fiscal"
        aside={<PreviewButton onClick={() => setPreview('footer')} />}
      >
        <F
          label="Nome da loja"
          autoComplete="organization"
          placeholder="Mikma Lençóis"
          value={settings.storeName}
          onChange={v => set('storeName', v)}
        />
        <F
          label="Slogan"
          hint="Uma frase curta que resume o que você faz"
          value={settings.storeSlogan}
          onChange={v => set('storeSlogan', v)}
          placeholder="Conforto direto da fábrica"
        />
        <F
          label="CNPJ"
          hint={
            !settings.storeCnpj
              ? 'Obrigatório no rodapé do site (Decreto 7.962/2013)'
              : isValidCnpj(settings.storeCnpj)
                ? 'CNPJ válido · aparece no rodapé'
                : 'CNPJ incompleto'
          }
          value={settings.storeCnpj ?? ''}
          mask={maskCnpj}
          onChange={v => set('storeCnpj', v)}
          placeholder="00.000.000/0000-00"
          maxLength={18}
        />
        <F
          label="Razão social"
          value={settings.nfeRazaoSocial ?? ''}
          onChange={v => set('nfeRazaoSocial', v)}
          maxLength={60}
          hint="Como está no cartão CNPJ. Aparece no rodapé junto do CNPJ e vai na nota fiscal."
        />
        <F
          label="País de origem dos produtos"
          value={settings.productOrigin ?? ''}
          onChange={v => set('productOrigin', v)}
          maxLength={40}
          placeholder="Brasil"
          hint="Aparece na ficha de cada produto (o Código de Defesa do Consumidor pede a origem)."
        />
        {(!(settings.storeCnpj || settings.nfeCnpj) ||
          !settings.nfeRazaoSocial?.trim() ||
          !settings.storeAddress?.trim() ||
          !settings.storeCity?.trim()) && (
          <p
            role="status"
            className="border rounded-xl border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[15px] leading-snug text-amber-800 sm:text-[12px] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
          >
            A lei do comércio eletrônico (Decreto 7.962/2013) pede que o site mostre CNPJ, razão social e endereço
            completo. Preencha aqui e em <strong>Endereço da loja</strong>.
          </p>
        )}
      </Card>

      <Card
        variant="painel"
        icon={IconPin}
        title="Endereço da loja"
        desc="Onde fica a loja física. Aparece no site e vai nas etiquetas de envio."
        aside={<PreviewButton onClick={() => setPreview('sobre')} />}
      >
        <Row>
          <F
            label="Rua"
            autoComplete="address-line1"
            value={settings.storeAddress}
            onChange={v => set('storeAddress', v)}
            placeholder="Rua das Flores"
          />
          <F
            label="Número"
            inputMode="numeric"
            autoComplete="off"
            value={settings.storeNumber}
            onChange={v => set('storeNumber', v)}
            placeholder="123"
          />
        </Row>
        <F
          label="Complemento (opcional)"
          autoComplete="address-line3"
          value={settings.storeComplement}
          onChange={v => set('storeComplement', v)}
          placeholder="Sala 2, fundos, etc."
        />
        <Row>
          <F
            label="Bairro"
            autoComplete="address-level3"
            value={settings.storeNeighborhood}
            onChange={v => set('storeNeighborhood', v)}
            placeholder="Centro"
          />
          <F
            label="CEP"
            inputMode="numeric"
            autoComplete="postal-code"
            value={settings.storeCep}
            mask={maskCep}
            onChange={v => set('storeCep', v)}
            placeholder="89000-000"
            maxLength={9}
            hint={!settings.storeCep ? undefined : isValidCep(settings.storeCep) ? 'CEP válido' : 'CEP incompleto'}
          />
        </Row>
        <Row>
          <F
            label="Cidade"
            autoComplete="address-level2"
            value={settings.storeCity}
            onChange={v => set('storeCity', v)}
            placeholder="Blumenau"
          />
          <F
            label="Estado"
            autoComplete="address-level1"
            value={settings.storeState}
            onChange={v => set('storeState', v.toUpperCase().slice(0, 2))}
            placeholder="SC"
            maxLength={2}
          />
        </Row>
      </Card>

      <Card
        variant="painel"
        icon={IconPhone}
        title="Contato"
        desc="Como o cliente fala com a loja: WhatsApp, e-mail e redes. Aparece no site."
        aside={<PreviewButton onClick={() => setPreview('footer')} />}
      >
        <F
          label="WhatsApp"
          type="tel"
          autoComplete="tel-national"
          value={settings.storePhone}
          mask={maskPhone}
          onChange={v => set('storePhone', v)}
          placeholder="(47) 99999-0000"
          maxLength={15}
          hint={
            !settings.storePhone
              ? 'Número principal de atendimento'
              : isValidPhone(settings.storePhone)
                ? 'Número principal de atendimento'
                : 'Telefone incompleto'
          }
        />
        <F
          label="Link do WhatsApp"
          type="url"
          value={settings.whatsappUrl ?? ''}
          onChange={v => set('whatsappUrl', v)}
          placeholder="https://wa.me/5547999990000"
          hint={
            settings.whatsappUrl && !isValidStoreLink('whatsappUrl', normalizeStoreLink(settings.whatsappUrl))
              ? 'O link precisa começar com https://wa.me/ ou https://api.whatsapp.com/'
              : 'Cole o link gerado em wa.me, é o botão "Falar no WhatsApp"'
          }
        />
        <F
          label="E-mail"
          type="email"
          autoComplete="email"
          value={settings.storeEmail}
          onChange={v => set('storeEmail', v)}
          placeholder="contato@minhaloja.com.br"
          hint={
            !settings.storeEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.storeEmail)
              ? undefined
              : 'E-mail incompleto'
          }
        />
        <F
          label="Instagram (opcional)"
          type="url"
          value={settings.instagramUrl ?? ''}
          onChange={v => set('instagramUrl', v)}
          placeholder="https://instagram.com/mikmalencois"
          hint={
            settings.instagramUrl && !isValidStoreLink('instagramUrl', normalizeStoreLink(settings.instagramUrl))
              ? 'O link precisa começar com https://instagram.com/'
              : 'Aparece no rodapé'
          }
        />
        <Divider label="Perfil da empresa no Google" />
        <F
          label="Link para avaliar no Google (opcional)"
          type="url"
          value={settings.googleReviewUrl ?? ''}
          onChange={v => set('googleReviewUrl', v.trim())}
          placeholder="https://g.page/r/..."
          hint={
            settings.googleReviewUrl && !isGoogleUrl(settings.googleReviewUrl)
              ? 'Esse não parece um link do Google. Copie em "Solicitar avaliações", no seu perfil.'
              : 'No Google, abra o seu perfil, toque em "Solicitar avaliações" e copie o link. Vai no e-mail depois da entrega e na página do pedido.'
          }
        />
        <F
          label="Link do perfil no Google Maps (opcional)"
          type="url"
          value={settings.googleBusinessUrl ?? ''}
          onChange={v => set('googleBusinessUrl', v.trim())}
          placeholder="https://maps.app.goo.gl/..."
          hint={
            settings.googleBusinessUrl && !isGoogleUrl(settings.googleBusinessUrl)
              ? 'Esse não parece um link do Google Maps.'
              : 'No Google Maps, abra a Mikma e toque em "Compartilhar". Liga o site ao perfil, para o Google saber que os dois são a mesma loja.'
          }
        />
      </Card>
    </div>
  );
}
