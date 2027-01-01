// Shared between server (settings.ts) and client (configuracoes/page.tsx)
// Must NOT be 'use client'

import { DEFAULT_BUSINESS_HOURS } from '@/lib/content/businessHours';
import { GATEWAY_FEE_DEFAULTS } from '@/lib/payments/gatewayFees';
import { TIME_ZONE } from '@/lib/utils/format';

export interface StoreSettings {
  storeName: string;
  storeSlogan: string;
  storeCity: string;
  storeState: string;
  storeAddress: string;
  storeNumber: string;
  storeComplement: string;
  storeNeighborhood: string;
  storeCep: string;
  storePhone: string;
  storeEmail: string;
  storeCnpj: string;
  /** País onde os produtos são feitos (CDC, art. 31: a oferta diz a origem). Padrão: Brasil. */
  productOrigin: string;
  instagramUrl: string;
  // Perfil da empresa no Google: o link do perfil (Maps) liga o site a ele
  // nos dados da loja, e o link de avaliação vai nos e-mails e no pedido.
  googleBusinessUrl: string;
  googleReviewUrl: string;
  whatsappUrl: string;
  topbarText: string;
  heroSubtitle: string;
  aboutPara1: string;
  aboutPara2: string;
  aboutPara3: string;
  // Página Sobre, hero
  aboutHeroLine1: string;
  aboutHeroLine2: string;
  // Página Sobre, sidebar stats
  aboutStat1Label: string;
  aboutStat1Value: string;
  aboutStat2Label: string;
  aboutStat2Value: string;
  aboutStat3Label: string;
  aboutStat3Value: string;
  // Página Sobre, botão WhatsApp
  aboutWhatsappLabel: string;
  // Página Sobre, timeline (array JSON serializado)
  aboutTimelineTitle: string;
  aboutTimeline: string; // JSON: [{year, label, desc}]
  originLat: number;
  originLng: number;
  originCep: string;
  localDeliveryRadiusKm: number;
  /** Dias úteis para postar o pedido depois do pagamento: entram no prazo mostrado ao cliente. */
  handlingDays: number;
  // Toggle editável no painel, troca instantaneamente entre credenciais de
  // teste e produção do Uber Direct (env vars separadas), sem precisar de
  // novo deploy. Nunca guarda client_secret aqui, só a flag.
  uberDirectSandboxMode?: boolean;
  // Mesma ideia do toggle acima, mas para a AbacatePay. Ambiente lá é
  // decidido por qual API key é usada (chave de Dev Mode vs produção),
  // não por outra URL — ver ABACATEPAY_SANDBOX_API_KEY em create-pix e
  // create-checkout. Nunca guarda a key aqui, só a flag.
  abacatePaySandboxMode?: boolean;
  // Nota fiscal (NF-e direto na SEFAZ), ver src/lib/nfe/config.ts. Vazio =
  // padrão de lá. O certificado nunca fica aqui (secureConfig, criptografado):
  // nfeCertificado só diz até quando o importado vale.
  nfeAutoEmit?: boolean;
  nfeAutoEmitSince?: string;
  nfeEnvironment?: 'producao' | 'homologacao';
  nfeCertificado?: { validTo: string };
  nfeCnpj?: string;
  nfeRazaoSocial?: string;
  nfeIe?: string;
  nfeCrt?: number;
  nfeSerie?: number;
  nfeProximoNumero?: number;
  nfeCodMunicipio?: string;
  nfeNcm?: string;
  nfeCsosn?: string;
  nfePisCofinsCst?: string;
  nfeCfopInterno?: string;
  nfeCfopInterestadual?: string;
  nfeNaturezaOperacao?: string;
  nfeDevCfopInterno?: string;
  nfeDevCfopInterestadual?: string;
  nfeDevCsosn?: string;
  nfeDevNaturezaOperacao?: string;
  nfeInfoAdicional?: string;
  // Reforma tributária (IBS/CBS do Simples, NT 2026.005) e Lei 12.741.
  // Alíquotas em texto ("1.2345"), vazio = não informada.
  nfeRtcInicio?: string;
  nfeRtcCst?: string;
  nfeRtcClassTrib?: string;
  nfeCAtivSN?: string;
  nfePIBSSN?: string;
  nfePCBSSN?: string;
  nfeTributosAprox?: string;
  defaultItemWeightKg: number;
  // Peso padrão (kg) sugerido no cadastro de produto conforme o tamanho da
  // 1ª variação, editável no popup "Pesos padrão" e sempre sobrescrevível
  // por produto — só acelera o cadastro repetitivo, não trava nada.
  defaultWeightsBySize: Partial<Record<'solteiro' | 'casal' | 'queen' | 'king' | 'berco' | 'unico', number>>;
  dispatchCutoffTime: string;
  freeShippingThresholdCents: number;
  // Teto de prejuízo acumulado (em centavos) que o "caixa de frete" tolera
  // antes de parar de oferecer frete grátis automaticamente. 0 = sem teto
  // (frete grátis sempre ativo quando o valor mínimo é atingido).
  freeShippingMaxLossCents: number;
  // Preço do site = preço da loja física + acréscimo (troca e frete do
  // site custam mais). 'exato' (103,95) ou '90' (104,90).
  // Pausa de vendas: navega e monta carrinho, mas não compra.
  // Modo natalino da loja (cores, neve, luzes, banner de Natal). Ver src/components/christmas.
  christmasMode: boolean;
  // Horário de fim de ano (dias especiais e férias), JSON. Ver HolidayHours em lib/content/businessHours.
  holidayHours: string;
  salesPaused: boolean;
  salesPausedMessage: string;
  salesPausedUntil: string; // AAAA-MM-DD, opcional
  sitePriceMarkupPct: number;
  sitePriceRounding: 'exato' | '90';
  // Taxas da AbacatePay (ver src/lib/payments/gatewayFees.ts). PIX vai no preço de
  // cada produto; cartão vai no total do pedido no cartão.
  abacateFeePixCents: number;
  abacateFeePixInPrice: boolean;
  abacateFeeCardFixedCents: number;
  // Taxa do cartão (%) para cada número de parcelas, 1x a 12x.
  abacateFeeCardPct1x: number;
  abacateFeeCardPct2x: number;
  abacateFeeCardPct3x: number;
  abacateFeeCardPct4x: number;
  abacateFeeCardPct5x: number;
  abacateFeeCardPct6x: number;
  abacateFeeCardPct7x: number;
  abacateFeeCardPct8x: number;
  abacateFeeCardPct9x: number;
  abacateFeeCardPct10x: number;
  abacateFeeCardPct11x: number;
  abacateFeeCardPct12x: number;
  abacateFeeCardToCustomer: boolean;
  // Última conferência da taxa do PIX numa cobrança real, e o aviso de
  // quando ela mudou (o painel mostra até a equipe dispensar).
  abacateFeeCheckedAt: string;
  abacateFeeNotice: string;
  // Margem de erro tolerada no despacho via Uber Direct: se o custo real
  // recotado no momento do despacho for maior que o frete cobrado do
  // cliente por mais do que essa margem, o despacho é bloqueado e exige
  // confirmação manual (forceOverspend) no painel. Usa-se o MAIOR entre o
  // valor fixo (centavos) e o percentual sobre o frete cobrado.
  uberOverspendMarginCents: number; // ex: 500 = R$5,00 fixo
  uberOverspendMarginPct: number; // ex: 20 = 20% do frete cobrado
  // Exigências na entrega Uber (doc: dropoff_verification e
  // undeliverable_action). Ver uberDropoffRules em lib/shipping/uberDirect.ts.
  uberPinEnabled: boolean; // código de 4 números que o cliente fala ao entregador
  uberPinMinCents: number; // a partir de quanto em itens o código vale
  uberPictureRequired: boolean; // foto do pacote entregue
  uberSignatureRequired: boolean; // nome e assinatura de quem recebe
  uberUndeliverableAction: 'return' | 'leave_at_door'; // ninguém em casa
  lowStockThreshold: number;
  // Horário de funcionamento (JSON serializado, ver src/lib/content/businessHours.ts)
  businessHours: string;
  businessHoursTimezone: string; // IANA, ex: "America/Sao_Paulo"
  // Payment
  creditMinOrderCents: number; // 0 = desabilitado; >0 = valor mínimo para habilitar cartão
  pixDiscountThresholdCents: number; // 0 = desabilitado; >0 = valor mínimo para aplicar desconto PIX
  pixDiscountPct: number; // percentual do desconto PIX (ex: 10 = 10%)
  // Teto de peças reservadas em pedidos aguardando pagamento por cliente
  // (conta e CPF). Ver lib/orders/reservedUnits. Só o admin muda.
  maxReservedUnitsPerCustomer: number;
  foundedYear: string;
  // Hero
  heroLine1: string;
  heroLine2: string;
  heroLine3: string;
  heroTrust1: string;
  heroTrust2: string;
  heroTrust3: string;
  heroTrust4: string;
  // Seção escura (CTA final)
  ctaSloganLine1: string;
  ctaSloganLine2: string;
  ctaBtn1: string;
  ctaBtn2: string;
  // Homepage, título da grade de produtos
  featuredTitle: string;
  sizeGuideRows: string;
  sizeGuideColumns: string;
  sizeGuideNote: string;
  bedSizeRows: string;
  bedSizeColumns: string;
  productTrust1: string;
  productTrust2: string;
  productTrust3: string;
}

export const STORE_DEFAULTS: StoreSettings = {
  storeName: '',
  storeSlogan: '',
  storeCity: '',
  storeState: '',
  storeAddress: '',
  storeNumber: '',
  storeComplement: '',
  storeNeighborhood: '',
  storeCep: '',
  storePhone: '',
  storeEmail: '',
  storeCnpj: '',
  productOrigin: 'Brasil',
  instagramUrl: '',
  googleBusinessUrl: '',
  googleReviewUrl: '',
  whatsappUrl: '',
  topbarText: '',
  heroSubtitle: '',
  aboutPara1: '',
  aboutPara2: '',
  aboutPara3: '',
  aboutHeroLine1: '',
  aboutHeroLine2: '',
  aboutStat1Label: 'Localização',
  aboutStat1Value: '',
  aboutStat2Label: 'Entrega local',
  aboutStat2Value: 'Cerca de 1h depois de sair da loja',
  aboutStat3Label: 'Cobertura',
  aboutStat3Value: 'Todo o Brasil',
  aboutWhatsappLabel: 'Falar no WhatsApp',
  aboutTimelineTitle: 'Nossa trajetória',
  aboutTimeline: JSON.stringify([
    {
      year: '2018',
      label: 'Fundação',
      desc: 'A Mikma nasce em Blumenau com o objetivo de levar qualidade têxtil direto da fábrica para as casas.',
    },
    { year: '2020', label: 'Entrega local', desc: 'Lançamos a entrega local para toda Blumenau.' },
    {
      year: '2022',
      label: 'Brasil todo',
      desc: 'Expandimos com frete nacional via PAC, SEDEX e transportadoras com rastreio em tempo real.',
    },
    {
      year: '2024',
      label: 'Loja online',
      desc: 'Inauguramos nossa loja virtual. Compra fácil, pagamento via PIX, confirmação automática.',
    },
  ]),
  originLat: 0,
  originLng: 0,
  originCep: '',
  localDeliveryRadiusKm: 10,
  handlingDays: 1,
  uberDirectSandboxMode: false,
  abacatePaySandboxMode: false,
  defaultItemWeightKg: 0.8,
  defaultWeightsBySize: {
    solteiro: 0.6,
    casal: 1.0,
    queen: 1.2,
    king: 1.5,
    berco: 0.4,
    unico: 0.8,
  },
  dispatchCutoffTime: '17:00',
  freeShippingThresholdCents: 0,
  freeShippingMaxLossCents: 50000, // R$500 de prejuízo acumulado tolerado por padrão
  christmasMode: false,
  holidayHours: '',
  salesPaused: false,
  salesPausedMessage: '',
  salesPausedUntil: '',
  sitePriceMarkupPct: 0,
  sitePriceRounding: 'exato',
  ...GATEWAY_FEE_DEFAULTS,
  abacateFeeCheckedAt: '',
  abacateFeeNotice: '',
  uberOverspendMarginCents: 500, // R$5,00 fixo
  uberOverspendMarginPct: 0, // 0 = só usa a margem fixa por padrão
  uberPinEnabled: false,
  uberPinMinCents: 30000, // R$ 300,00
  uberPictureRequired: false,
  uberSignatureRequired: false,
  uberUndeliverableAction: 'return', // padrão da Uber: volta para a loja
  lowStockThreshold: 3,
  businessHours: JSON.stringify(DEFAULT_BUSINESS_HOURS),
  businessHoursTimezone: TIME_ZONE,
  creditMinOrderCents: 0,
  pixDiscountThresholdCents: 180000, // R$ 1.800,00
  pixDiscountPct: 10,
  maxReservedUnitsPerCustomer: 30,
  foundedYear: '2018',
  heroLine1: '',
  heroLine2: '',
  heroLine3: '',
  heroTrust1: '',
  heroTrust2: '',
  heroTrust3: '',
  heroTrust4: '',
  ctaSloganLine1: '',
  ctaSloganLine2: '',
  ctaBtn1: '',
  ctaBtn2: '',
  featuredTitle: 'Escolhas da semana',
  // Igual ao cartão que vai dentro da embalagem (lençol = medida do colchão).
  sizeGuideRows: JSON.stringify([
    { Tamanho: 'Solteiro', Lençol: '88×188×40', Fronha: '50×70' },
    { Tamanho: 'Casal', Lençol: '138×188×40', Fronha: '50×70' },
    { Tamanho: 'Queen', Lençol: '158×198×40', Fronha: '50×70' },
    { Tamanho: 'King', Lençol: '193×198×40', Fronha: '50×70' },
    { Tamanho: 'Par de fronhas', Lençol: '', Fronha: '50×70' },
  ]),
  sizeGuideColumns: JSON.stringify(['Tamanho', 'Lençol', 'Fronha']),
  sizeGuideNote: 'Medidas podem variar ±2 cm após lavagem. Recomendamos lavar antes do primeiro uso.',
  bedSizeColumns: JSON.stringify(['Tamanho', 'Cama', 'Comprimento', 'Largura']),
  bedSizeRows: JSON.stringify([
    { Tamanho: 'Solteiro', Cama: '0,88m', Comprimento: '2,20m', Largura: '1,40m' },
    { Tamanho: 'Solteiro Plus', Cama: '1,00m', Comprimento: '2,20m', Largura: '1,50m' },
    { Tamanho: 'Casal', Cama: '1,38m', Comprimento: '2,28m', Largura: '1,80m' },
    { Tamanho: 'Queen', Cama: '1,58m', Comprimento: '2,28m', Largura: '2,10m' },
    { Tamanho: 'King', Cama: '1,93m', Comprimento: '2,28m', Largura: '2,40m' },
  ]),
  productTrust1: 'Entrega local em Blumenau: cerca de 1h depois de sair da loja',
  productTrust2: 'Frete para todo o Brasil com rastreio',
  productTrust3: 'Pagamento PIX com confirmação imediata',
};

// Textos padrão antigos que ficaram gravados no banco quando o painel
// salvou as configurações: a entrega local é cobrada, então o "sem custo
// adicional" da linha do tempo da página Sobre enganava o cliente.
const LEGACY_COPY: Array<[string, string]> = [
  ['entrega em até 1h para toda Blumenau, sem custo adicional.', 'a entrega local para toda Blumenau.'],
  ['entrega em até 1h para toda Blumenau.', 'a entrega local para toda Blumenau.'],
];

// "Em até 1h" não contava o preparo nem a espera pelo entregador. Só troca o
// que é igual ao exemplo antigo: o que a loja escreveu fica como está.
const LEGACY_VALUES: Partial<Record<keyof StoreSettings, [old: string[], now: string]>> = {
  heroTrust1: [['Entrega em 1h em Blumenau'], ''],
  productTrust1: [['Entrega local em Blumenau em até 1h'], STORE_DEFAULTS.productTrust1],
  aboutStat2Value: [['Até 1 hora'], STORE_DEFAULTS.aboutStat2Value],
};

/** Padrões + o que está salvo, com os textos antigos corrigidos. */
export function withStoreDefaults(saved: Record<string, unknown> | undefined): StoreSettings {
  const merged = { ...STORE_DEFAULTS, ...(saved ?? {}) } as StoreSettings;
  // Origem salva vazia (antes de existir o padrão) volta para Brasil.
  if (!String(merged.productOrigin ?? '').trim()) merged.productOrigin = STORE_DEFAULTS.productOrigin;
  const texts = merged as unknown as Record<string, unknown>;
  for (const [key, [old, now]] of Object.entries(LEGACY_VALUES)) {
    if (typeof texts[key] === 'string' && old.includes(texts[key].trim())) texts[key] = now;
  }
  if (typeof merged.aboutTimeline === 'string') {
    let t = merged.aboutTimeline;
    for (const [from, to] of LEGACY_COPY) t = t.split(from).join(to);
    merged.aboutTimeline = t;
  }
  return merged;
}
