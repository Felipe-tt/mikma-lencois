'use client';
import { doc, setDoc } from 'firebase/firestore';
import React, { useEffect, useRef, useState } from 'react';

import { BusinessHoursEditor } from '@/components/painel/BusinessHoursEditor';
import { NfeCertificate } from '@/components/painel/NfeCertificate';
import { NfeContabilidade } from '@/components/painel/NfeContabilidade';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { FooterPreview } from '@/components/painel/preview/FooterPreview';
import { HeroPreview, FeaturedPreview, CtaPreview } from '@/components/painel/preview/HomePreview';
import { ProductTrustPreview, SizeGuidePreview } from '@/components/painel/preview/ProductPreview';
import { SobrePreview } from '@/components/painel/preview/SobrePreview';
import { PreviewModal, PreviewButton } from '@/components/painel/PreviewModal';
import { GatewayFeesCard } from '@/components/painel/settings/GatewayFeesCard';
import { HolidayHoursEditor } from '@/components/painel/settings/HolidayHoursEditor';
import {
  CARD_ICON_MAP,
  Row,
  Divider,
  Info,
  F,
  TA,
  Toggle,
  Num,
  TableEditor,
  TimelineEditor,
} from '@/components/painel/settings/SettingsFields';
import { TeamPanel } from '@/components/painel/settings/TeamPanel';
import { useAuth } from '@/components/providers/AuthContext';
import { Card } from '@/components/ui/Card';
import {
  IconBell,
  IconBolt,
  IconBox,
  IconCard,
  IconCheck,
  IconClock,
  IconEdit,
  IconGift,
  IconImage,
  IconPhone,
  IconPin,
  IconReceipt,
  IconRuler,
  IconShield,
  IconTrend,
  IconTruck,
} from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { sitePriceCents, siteRuleFrom } from '@/lib/catalog/sitePrice';
import { parseBusinessHours, serializeBusinessHours } from '@/lib/content/businessHours';
import { isGoogleUrl } from '@/lib/content/googleProfile';
import { STORE_LINK_FIELDS, isValidStoreLink, normalizeStoreLink, storeLinksError } from '@/lib/content/storeLinks';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { loadStoreSettings } from '@/lib/hooks/useStoreSettings';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { CATIV_SN, NFE_DEFAULTS, percent } from '@/lib/nfe/config';
import { DEFAULT_MAX_RESERVED_UNITS, MAX_RESERVED_UNITS_CAP, maxReservedUnits } from '@/lib/orders/reservedUnits';
import { cardMinCents } from '@/lib/payments/orderPricing';
import { callApi } from '@/lib/platform/callApi';
import { STORE_DEFAULTS, withStoreDefaults, type StoreSettings } from '@/lib/settings/storeSettings';
import { maskCnpj, isValidCnpj, maskPhone, isValidPhone, maskCep, isValidCep, onlyDigits } from '@/lib/shared/masks';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

type Tab = 'loja' | 'vitrine' | 'produto' | 'entrega' | 'fiscal' | 'equipe';

const TABS: Array<{ id: Tab; icon: string; label: string; sub: string }> = [
  { id: 'loja', icon: 'loja', label: 'Minha loja', sub: 'Horário, férias, contato' },
  { id: 'vitrine', icon: 'vitrine', label: 'Vitrine', sub: 'Textos do site' },
  { id: 'produto', icon: 'produto', label: 'Produtos', sub: 'Preço e medidas' },
  { id: 'entrega', icon: 'entrega', label: 'Entrega', sub: 'Frete e pagamento' },
];

// Só admin vê essa aba, sellers não gerenciam quem tem acesso ao painel.
const EQUIPE_TAB: { id: Tab; icon: string; label: string; sub: string } = {
  id: 'equipe',
  icon: 'shield',
  label: 'Equipe',
  sub: 'Quem acessa o painel',
};
// Nota fiscal: certificado A1 e dados fiscais, só admin (antes ficava no
// fim da aba Entrega, onde ninguém achava).
const FISCAL_TAB: { id: Tab; icon: string; label: string; sub: string } = {
  id: 'fiscal',
  icon: 'receipt',
  label: 'Nota fiscal',
  sub: 'Certificado e NF-e',
};

// Campos da NF-e que, errados, cairiam calados no padrão (ou travariam a
// emissão): melhor avisar ao salvar.
function nfeSettingsError(s: StoreSettings): string {
  const t = (v?: string) => (v ?? '').trim();
  if (s.nfeCrt !== undefined && s.nfeCrt !== 1 && s.nfeCrt !== 4) {
    return 'Regime (CRT): o site só emite para 1 (Simples Nacional) ou 4 (MEI).';
  }
  if (t(s.nfeRtcInicio) && !/^\d{4}-\d{2}-\d{2}$/.test(t(s.nfeRtcInicio))) {
    return 'Data de início do IBS e da CBS inválida.';
  }
  if (t(s.nfeCAtivSN) && !CATIV_SN.includes(t(s.nfeCAtivSN))) {
    return `Atividade do Simples (cAtivSN) inválida: use ${CATIV_SN.join(', ')}.`;
  }
  if (t(s.nfeRtcCst) && !/^\d{3}$/.test(t(s.nfeRtcCst))) return 'O CST do IBS e da CBS precisa ter 3 dígitos.';
  if (t(s.nfeRtcClassTrib) && !/^\d{6}$/.test(t(s.nfeRtcClassTrib))) {
    return 'A classificação tributária (cClassTrib) precisa ter 6 dígitos.';
  }
  const pct: Array<[string | undefined, string]> = [
    [s.nfePIBSSN, 'Alíquota do IBS'],
    [s.nfePCBSSN, 'Alíquota da CBS'],
    [s.nfeTributosAprox, 'Percentual de tributos aproximados'],
  ];
  for (const [v, nome] of pct) {
    if (t(v) && percent(v) === null) return `${nome} inválida: use um número de 0 a 99,9999, com até 4 casas.`;
  }
  return '';
}

// O que se ajusta uma vez e quase nunca mais fica recolhido: a aba abre
// com o que o vendedor usa no dia a dia.
function MaisOpcoes({ desc, children }: { desc: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="border border-mist bg-white flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3 transition-colors select-none hover:bg-warm dark:bg-warm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold text-ink">Mais opções</span>
          <span className="mt-0.5 block text-[15px] leading-snug text-mid sm:text-[13px]">{desc}</span>
        </span>
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="shrink-0 text-mid transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="flex flex-col gap-5 pt-5">{children}</div>
    </details>
  );
}

export default function ConfiguracoesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const visibleTabs = isAdmin ? [...TABS, FISCAL_TAB, EQUIPE_TAB] : TABS;
  const [settings, setSettings] = useState<StoreSettings>(STORE_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // "Salvo" fica 1,5 s na barra e ela some; antes a linha de aviso sumia
  // primeiro e a barra encolhia embaixo do dedo.
  const [saved, flashSaved] = useFlash(1500);
  const [saveError, setSaveError] = useState('');
  const [tab, setTab] = useState<Tab>('loja');
  const [preview, setPreview] = useState<
    null | 'hero' | 'featured' | 'cta' | 'footer' | 'sobre' | 'trust' | 'sizeguide'
  >(null);
  const [shippingLedger, setShippingLedger] = useState<{
    collectedCents: number;
    spentCents: number;
    balanceCents: number;
  } | null>(null);
  const [recalculando, setRecalculando] = useState(false);

  // Último estado salvo: o salvamento grava só o que mudou. Mandar o
  // formulário inteiro incluía valores padrão de campos que nunca foram
  // gravados (ex.: desconto PIX), e as regras recusavam o vendedor.
  const savedRef = useRef<StoreSettings>(STORE_DEFAULTS);
  // Cópia em estado do último salvo, pra saber na tela se há mudança pendente.
  const [savedSnapshot, setSavedSnapshot] = useState<StoreSettings>(STORE_DEFAULTS);
  const [loadError, setLoadError] = useState(false);
  const dirty = JSON.stringify(settings) !== JSON.stringify(savedSnapshot);

  // Avisa antes de sair com mudanças não salvas: fechar a aba e também
  // navegar pela barra de baixo ou pelo menu (só beforeunload não pegava).
  useUnsavedGuard(dirty && !saving);

  useEffect(() => {
    loadStoreSettings()
      .then(data => {
        const merged = data ? withStoreDefaults(data) : STORE_DEFAULTS;
        savedRef.current = merged;
        setSavedSnapshot(merged);
        setSettings(merged);
      })
      .catch(err => {
        console.error('[configuracoes] falha ao carregar', err);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  // Abrir lê o saldo gravado; Recalcular relê todos os pedidos (o servidor
  // também refaz 1 vez por dia e ao apagar pedido).
  interface Ledger {
    collectedCents: number;
    spentCents: number;
    balanceCents: number;
  }
  useEffect(() => {
    if (!user) return;
    callApi<Ledger>('/api/painel/shipping-ledger')
      .then(({ res, data }) => {
        if (res.ok) setShippingLedger(data as Ledger);
      })
      .catch(() => {});
  }, [user]);
  const recalcularCaixa = () => {
    setRecalculando(true);
    callApi<Ledger>('/api/painel/shipping-ledger', { method: 'POST' })
      .then(({ res, data }) => {
        if (res.ok) setShippingLedger(data as Ledger);
      })
      .catch(() => {})
      .finally(() => setRecalculando(false));
  };

  // null = ainda não sabemos; só trava o teste de pagamento quando o servidor confirma que falta a chave.
  const [abacateTestKey, setAbacateTestKey] = useState<boolean | null>(null);
  useEffect(() => {
    if (!user) return;
    callApi('/api/painel/pagamento-ambiente')
      .then(({ res, data }) => {
        if (res.ok) setAbacateTestKey(!!data.teste);
      })
      .catch(() => {});
  }, [user]);

  const [priceMsg, setPriceMsg] = useState('');
  // Acréscimo gravado mas preços do site ainda não refeitos.
  const [precosPendentes, setPrecosPendentes] = useState(false);
  const set = (field: keyof StoreSettings, value: string | number | boolean) =>
    setSettings(s => ({ ...s, [field]: value }));

  const handleSave = async () => {
    // CEP da loja alimenta a cotação de frete (origem do envio) -
    // um CEP incompleto aqui só quebra na hora de despachar um pedido,
    // bem mais tarde e mais difícil de diagnosticar. Bloqueia antes.
    if (settings.storeCep && !isValidCep(settings.storeCep)) {
      setSaveError('CEP da loja incompleto, confira antes de salvar.');
      return;
    }
    if (settings.storePhone && !isValidPhone(settings.storePhone)) {
      setSaveError('Telefone/WhatsApp incompleto, confira antes de salvar.');
      return;
    }
    if (settings.storeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.storeEmail)) {
      setSaveError('E-mail da loja inválido, confira antes de salvar.');
      return;
    }
    if (settings.storeCnpj && !isValidCnpj(settings.storeCnpj)) {
      setSaveError('CNPJ incompleto, confira antes de salvar.');
      return;
    }
    if (settings.nfeCnpj && !isValidCnpj(settings.nfeCnpj)) {
      setSaveError('CNPJ da nota fiscal inválido, confira antes de salvar.');
      return;
    }
    if (settings.nfeNcm && onlyDigits(settings.nfeNcm).length !== 8) {
      setSaveError('O NCM da nota fiscal precisa ter 8 dígitos.');
      return;
    }
    const nfeErro = nfeSettingsError(settings);
    if (nfeErro) {
      setSaveError(nfeErro);
      return;
    }
    // Links da loja: só https e o domínio esperado (a regra do Firestore
    // confere igual). Confere só o que mudou, como a regra.
    const toSave: StoreSettings = { ...settings };
    for (const f of STORE_LINK_FIELDS) toSave[f] = normalizeStoreLink(String(settings[f] ?? ''));
    const linkErro = storeLinksError(
      Object.fromEntries(STORE_LINK_FIELDS.filter(f => toSave[f] !== savedRef.current[f]).map(f => [f, toSave[f]])),
    );
    if (linkErro) {
      setSaveError(linkErro);
      return;
    }
    setSaveError('');
    if (STORE_LINK_FIELDS.some(f => toSave[f] !== settings[f])) setSettings(toSave);
    const changed = Object.fromEntries(
      Object.entries(toSave).filter(
        ([k, v]) => JSON.stringify(v) !== JSON.stringify(savedRef.current[k as keyof StoreSettings]),
      ),
    );
    const mudouAcrescimo = [
      'sitePriceMarkupPct',
      'sitePriceRounding',
      'abacateFeePixCents',
      'abacateFeePixInPrice',
    ].some(k => k in changed);
    if (Object.keys(changed).length === 0 && !precosPendentes) {
      flashSaved();
      return;
    }
    setSaving(true);
    try {
      if (Object.keys(changed).length > 0) {
        await setDoc(doc(db, 'settings', 'store'), changed, { merge: true });
        savedRef.current = toSave;
        setSavedSnapshot(toSave);
      }
      // Acréscimo mudou: refaz o preço do site de todos os produtos. Se
      // falhar, o próximo "Salvar" tenta de novo: antes o acréscimo já
      // estava gravado, nada mudava no formulário e o salvar não refazia
      // os preços, apesar do aviso dizer "Salve de novo".
      if (mudouAcrescimo || precosPendentes) {
        setPriceMsg('');
        const out = await callApi<{ products: number }>('/api/painel/precos-site', { method: 'POST' }).catch(
          () => null,
        );
        setPrecosPendentes(!out?.res.ok);
        setPriceMsg(
          out?.res.ok
            ? `Preços do site atualizados em ${out.data.products ?? 0} ${out.data.products === 1 ? 'produto' : 'produtos'}.`
            : 'O acréscimo foi salvo, mas os preços do site não foram atualizados. Toque em "Atualizar preços do site" para tentar de novo.',
        );
      }
    } catch (err) {
      console.error('[configuracoes] falha ao salvar', err);
      setSaving(false);
      const denied = (err as { code?: string })?.code === 'permission-denied';
      setSaveError(
        denied
          ? 'Só o administrador pode mudar desconto PIX, frete grátis, valores mínimos e modos de teste. Desfaça essas mudanças ou peça a um admin.'
          : 'Não foi possível salvar. Verifique sua conexão e tente de novo.',
      );
      return;
    }
    // Best-effort: revalida as páginas públicas da loja (ISR) pra mudança
    // aparecer na hora, sem depender do intervalo de revalidate de cada
    // página (até 24h em /sobre, /termos, /privacidade). Falha aqui nunca
    // deve impedir o salvamento, a config já está no Firestore de
    // qualquer jeito, só o cache demoraria mais pra atualizar sozinho.
    try {
      await callApi('/api/painel/revalidate-store', { method: 'POST' });
    } catch {
      /* ignora, cache expira sozinho de qualquer forma */
    }
    setSaving(false);
    flashSaved();
  };

  // Ctrl+S (⌘+S no Mac) salva, como em qualquer editor. Antes abria o
  // "Salvar página como" do navegador, a reação que os dedos já têm.
  const saveShortcut = useRef<() => void>(() => {});
  useEffect(() => {
    saveShortcut.current = () => {
      if (tab !== 'equipe' && !saving && (dirty || precosPendentes)) void handleSave();
    };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      saveShortcut.current();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (loadError) {
    return (
      <div className="mx-auto max-w-5xl">
        <PanelErrorState onRetry={() => window.location.reload()} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        {[1, 2, 3].map(i => (
          <div key={i} className="skeleton border border-mist h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  // O vendedor vê os valores de dinheiro, mas quem muda é o admin
  // (firestore.rules): avisa antes, em vez de só recusar ao salvar.
  const soAdmin = !isAdmin && (
    <p className="rounded-xl bg-warm px-3.5 py-2.5 text-[15px] leading-snug text-mid sm:text-[13px]">
      Só o administrador pode mudar este valor. Se precisar, peça a ele.
    </p>
  );

  return (
    <div className="mx-auto max-w-5xl pb-20">
      {/* Título */}
      <div className="mb-6">
        <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Configurações</h1>
        <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[14px]">
          Escolha um assunto abaixo. Depois de mudar o que precisa, toque em{' '}
          <strong className="font-semibold text-ink">Salvar alterações</strong>, no fim da tela.
        </p>
      </div>

      {/* Tabs */}
      {/* No celular, duas colunas com todas as abas à vista (antes uma fila
          que rolava de lado escondia "Entrega"); no desktop, uma linha. */}
      <div
        className="mb-8 grid grid-cols-2 gap-1.5 rounded-2xl bg-warm p-1 sm:[grid-template-columns:var(--tab-cols)]"
        style={{ '--tab-cols': `repeat(${visibleTabs.length}, minmax(0, 1fr))` } as React.CSSProperties}
      >
        {visibleTabs.map(t => {
          const TabIcon = CARD_ICON_MAP[t.icon];
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`grid min-h-14 grid-cols-[auto_1fr] items-center gap-x-2.5 rounded-xl px-3 py-2 text-left transition-colors duration-150 sm:flex sm:flex-col sm:gap-1 sm:px-1 sm:py-3 sm:text-center ${
                tab === t.id ? 'bg-ink text-paper shadow-sm' : 'text-mid hover:bg-mist'
              }`}
            >
              {TabIcon && <TabIcon size={20} className={`row-span-2 ${tab === t.id ? 'text-paper' : 'text-mid'}`} />}
              <span className="text-[15px] leading-tight font-bold sm:text-[13px]">{t.label}</span>
              <span
                className={`text-[13px] leading-tight sm:text-[12px] ${tab === t.id ? 'text-paper/80' : 'text-mid'}`}
              >
                {t.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── MINHA LOJA ── */}
      {tab === 'loja' && (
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
      )}

      {/* ── VITRINE ── */}
      {/* Dia a dia: a faixa de aviso e o banner. Textos que se escrevem uma
          vez (selos, chamada final, Sobre nós) ficam em "Mais opções". */}
      {tab === 'vitrine' && (
        <div className="flex flex-col gap-5">
          <Card
            variant="painel"
            icon={IconBell}
            title="Faixa de aviso no topo do site"
            desc="Uma frase curta numa faixa bem no alto de todas as páginas. Boa para avisar promoção ou frete grátis."
            aside={<PreviewButton onClick={() => setPreview('hero')} />}
          >
            <F
              label="Texto da faixa"
              value={settings.topbarText}
              onChange={v => set('topbarText', v)}
              placeholder="Entrega grátis acima de R$ 199 · Blumenau em 1h"
              hint="Aparece assim que você salvar. Para tirar a faixa do site, apague o texto e salve."
            />
          </Card>

          <Card
            variant="painel"
            icon={IconImage}
            title="Frase grande da página inicial"
            desc="A primeira coisa que o cliente lê ao abrir o site. São 3 linhas; a do meio fica em laranja."
            aside={<PreviewButton onClick={() => setPreview('hero')} />}
          >
            <F
              label="Linha 1"
              value={settings.heroLine1 ?? ''}
              onChange={v => set('heroLine1', v)}
              placeholder="O conforto"
            />
            <F
              label="Linha 2 (laranja)"
              value={settings.heroLine2 ?? ''}
              onChange={v => set('heroLine2', v)}
              placeholder="que acompanha"
              hint="Use a parte que você quer que chame mais atenção."
            />
            <F
              label="Linha 3"
              value={settings.heroLine3 ?? ''}
              onChange={v => set('heroLine3', v)}
              placeholder="seus sonhos."
              hint="Linha em branco: o site usa o texto de exemplo. Toque em Visualizar para ver como fica."
            />
          </Card>

          <MaisOpcoes desc="Frases embaixo do banner, título dos destaques, fim da página inicial e página Sobre nós. Quase nunca precisa mexer.">
            <Card
              variant="painel"
              icon={IconCheck}
              title="Frases embaixo do banner"
              desc="4 frases curtas logo abaixo da frase grande. Dizem por que vale comprar aqui."
              aside={<PreviewButton onClick={() => setPreview('hero')} />}
            >
              {[1, 2, 3, 4].map(n => (
                <F
                  key={n}
                  label={`Frase ${n}`}
                  value={(settings as unknown as Record<string, string>)[`heroTrust${n}`] ?? ''}
                  onChange={v => set(`heroTrust${n}` as keyof StoreSettings, v)}
                  placeholder={
                    [
                      'Entrega em 1h em Blumenau',
                      'Frete para todo o Brasil',
                      'PIX ou cartão',
                      'Qualidade direto de fábrica',
                    ][n - 1]
                  }
                  hint={
                    n === 4
                      ? 'Frase em branco: o site usa o exemplo. Só escreva o que a loja cumpre de verdade.'
                      : undefined
                  }
                />
              ))}
            </Card>

            <Card
              variant="painel"
              icon={IconTrend}
              title="Título dos produtos em destaque"
              desc="O nome que aparece em cima dos produtos em destaque, na página inicial."
              aside={<PreviewButton onClick={() => setPreview('featured')} />}
            >
              <F
                label="Título"
                value={settings.featuredTitle}
                onChange={v => set('featuredTitle', v)}
                placeholder="Escolhas da semana"
                hint="Em branco, o site escreve Destaques."
              />
            </Card>

            <Card
              variant="painel"
              icon={IconBolt}
              title="Fim da página inicial"
              desc="A faixa escura no fim da página inicial: uma frase e dois botões. Um leva para os produtos, o outro para a página Sobre nós."
              aside={<PreviewButton onClick={() => setPreview('cta')} />}
            >
              <F
                label="Linha 1 da frase"
                value={settings.ctaSloganLine1 ?? ''}
                onChange={v => set('ctaSloganLine1', v)}
                placeholder="Feito em Blumenau."
              />
              <F
                label="Linha 2 (em laranja)"
                value={settings.ctaSloganLine2 ?? ''}
                onChange={v => set('ctaSloganLine2', v)}
                placeholder="Dorme bem."
              />
              <Row>
                <F
                  label="Botão que leva aos produtos"
                  value={settings.ctaBtn1 ?? ''}
                  onChange={v => set('ctaBtn1', v)}
                  placeholder="Comprar agora"
                />
                <F
                  label="Botão que leva ao Sobre nós"
                  value={settings.ctaBtn2 ?? ''}
                  onChange={v => set('ctaBtn2', v)}
                  placeholder="Nossa história"
                />
              </Row>
            </Card>

            <Card
              variant="painel"
              icon={IconShield}
              title="Página Sobre nós"
              desc="A página onde o cliente conhece a história da loja."
              aside={<PreviewButton onClick={() => setPreview('sobre')} />}
            >
              <Row>
                <F
                  label="Título, parte em laranja"
                  value={settings.aboutHeroLine1}
                  onChange={v => set('aboutHeroLine1', v)}
                  placeholder={settings.storeName || 'Mikma Lençóis'}
                />
                <F
                  label="Título, parte em cinza"
                  value={settings.aboutHeroLine2}
                  onChange={v => set('aboutHeroLine2', v)}
                  placeholder={`em ${settings.storeCity || 'Blumenau'}, SC.`}
                />
              </Row>
              <TA
                label="Primeiro parágrafo: como a loja começou"
                rows={4}
                value={settings.aboutPara1}
                onChange={v => set('aboutPara1', v)}
                placeholder="Conte como a loja nasceu e o que você vende..."
              />
              <TA
                label="Segundo parágrafo (opcional)"
                rows={3}
                value={settings.aboutPara2}
                onChange={v => set('aboutPara2', v)}
              />
              <TA
                label="Terceiro parágrafo (opcional)"
                rows={3}
                value={settings.aboutPara3}
                onChange={v => set('aboutPara3', v)}
                hint="Parágrafo em branco não aparece no site."
              />
              <Divider label="Quadros ao lado do texto" />
              <p className="-mt-2 text-[15px] leading-snug text-mid sm:text-[13px]">
                Três quadrinhos com uma informação rápida cada, como cidade e prazo de entrega.
              </p>
              {(
                [
                  { lf: 'aboutStat1Label', vf: 'aboutStat1Value', pl: 'Localização', pv: 'Blumenau, SC' },
                  { lf: 'aboutStat2Label', vf: 'aboutStat2Value', pl: 'Entrega local', pv: 'Até 1 hora' },
                  { lf: 'aboutStat3Label', vf: 'aboutStat3Value', pl: 'Cobertura', pv: 'Todo o Brasil' },
                ] as const
              ).map((r, i) => (
                <Row key={i}>
                  <F
                    label={`Quadro ${i + 1}: assunto`}
                    value={(settings as unknown as Record<string, string>)[r.lf]}
                    onChange={v => set(r.lf as keyof StoreSettings, v)}
                    placeholder={r.pl}
                  />
                  <F
                    label={`Quadro ${i + 1}: informação`}
                    value={(settings as unknown as Record<string, string>)[r.vf]}
                    onChange={v => set(r.vf as keyof StoreSettings, v)}
                    placeholder={r.pv}
                  />
                </Row>
              ))}
              <F
                label="Texto do botão do WhatsApp"
                value={settings.aboutWhatsappLabel}
                onChange={v => set('aboutWhatsappLabel', v)}
                placeholder="Falar no WhatsApp"
                hint="O botão abre o WhatsApp da loja (o número fica em Minha loja, Contato)."
              />
              <Divider label="História da loja, ano a ano" />
              <F
                label="Título dessa parte"
                value={settings.aboutTimelineTitle}
                onChange={v => set('aboutTimelineTitle', v)}
                placeholder="Nossa trajetória"
              />
              <TimelineEditor value={settings.aboutTimeline} onChange={v => set('aboutTimeline', v)} />
            </Card>
          </MaisOpcoes>
        </div>
      )}

      {/* ── PRODUTOS ── */}
      {tab === 'produto' && (
        <div className="flex flex-col gap-5">
          <Card
            variant="painel"
            icon={IconReceipt}
            title="Preço no site"
            desc="No cadastro você digita o preço da loja física. O site cobra esse preço mais o acréscimo daqui, para cobrir troca e frete das vendas pela internet."
          >
            <Num
              label="Acréscimo no site (%)"
              value={settings.sitePriceMarkupPct ?? 0}
              onChange={v => set('sitePriceMarkupPct', Math.min(100, Math.max(0, v)))}
              min={0}
              max={100}
              hint={
                (settings.sitePriceMarkupPct ?? 0) === 0
                  ? 'Sem acréscimo: o site cobra o mesmo preço da loja.'
                  : 'Vale para todos os produtos. No cadastro você digita o preço da loja.'
              }
            />
            <div className="mt-4">
              <p className="mb-2 text-[15px] font-semibold text-mid sm:text-[13px]">Como fica o preço</p>
              <div role="radiogroup" aria-label="Como fica o preço" className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['exato', 'Valor exato'],
                    ['90', 'Terminar em ,90'],
                  ] as const
                ).map(([value, label]) => {
                  const on = (settings.sitePriceRounding ?? 'exato') === value;
                  const example = sitePriceCents(9900, {
                    ...siteRuleFrom(settings),
                    rounding: value,
                  });
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set('sitePriceRounding', value)}
                      className={`border rounded-xl px-3.5 py-3 text-left transition-colors ${on ? 'border-ink bg-warm' : 'border-mist hover:border-mist-d'}`}
                    >
                      <span className="block text-[15px] font-semibold text-ink sm:text-[14px]">{label}</span>
                      <span className="tabular-nums mt-0.5 block text-[15px] text-mid sm:text-[13px]">
                        R$ 99,00 na loja vira {formatCurrency(example)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[15px] leading-snug text-mid sm:text-[13px]">
                Ao salvar uma mudança aqui, o site refaz o preço de todos os produtos sozinho.
              </p>
              {priceMsg && (
                <p
                  role="status"
                  className={`mt-3 text-[15px] sm:text-[13px] ${precosPendentes ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}
                >
                  {priceMsg}
                </p>
              )}
            </div>
          </Card>

          <Card
            variant="painel"
            icon={IconRuler}
            title="Medidas da embalagem"
            desc="As medidas do cartão que vai dentro de cada pacote. O cliente vê na página do produto, embaixo do tamanho que escolhe."
            aside={<PreviewButton onClick={() => setPreview('sizeguide')} />}
          >
            <Info>
              Copie do cartão da embalagem: o <strong>lençol</strong> em largura × comprimento × altura (ex.: 88 × 188 ×
              40) e a <strong>fronha</strong> em largura × comprimento (ex.: 50 × 70). O site escreve sozinho “01 Lençol
              (88 × 188 × 40 cm) / 01 fronha (50 × 70 cm)”: Solteiro com 1 fronha, os outros com 2. A calculadora de
              tamanhos do site usa esses mesmos números. Para a fronha avulsa, crie uma linha “Par de fronhas” e
              preencha só a fronha.
            </Info>
            <TableEditor
              measures
              colsJson={settings.sizeGuideColumns}
              rowsJson={settings.sizeGuideRows}
              onRowsChange={v => set('sizeGuideRows', v)}
            />
            <F
              label="Recado embaixo das medidas"
              value={settings.sizeGuideNote ?? ''}
              onChange={v => set('sizeGuideNote', v)}
              placeholder="Medidas podem variar ±2 cm após lavagem. Recomendamos lavar antes do primeiro uso."
              hint="Opcional. Aparece para o cliente logo abaixo das medidas."
            />
            <details className="border border-mist rounded-xl">
              <summary className="cursor-pointer px-3 py-3 text-[15px] text-mid select-none sm:text-[14px]">
                Nomes das colunas (só mexa se souber)
              </summary>
              <div className="px-3 pt-2 pb-3">
                <F
                  label="Peças (separadas por vírgula; a primeira é o nome do tamanho)"
                  value={(() => {
                    try {
                      return JSON.parse(settings.sizeGuideColumns || '[]').join(', ');
                    } catch {
                      return '';
                    }
                  })()}
                  onChange={v =>
                    set(
                      'sizeGuideColumns',
                      JSON.stringify(
                        v
                          .split(',')
                          .map((s: string) => s.trim())
                          .filter(Boolean),
                      ),
                    )
                  }
                  placeholder="Tamanho, Lençol, Fronha"
                />
              </div>
            </details>
          </Card>

          <MaisOpcoes desc="Frases de garantia no produto e taxas do pagamento. Quase nunca precisa mexer.">
            <Card
              variant="painel"
              icon={IconShield}
              title="Frases de garantia no produto"
              desc="3 frases curtas que aparecem na página de cada produto, embaixo do botão de comprar."
              aside={<PreviewButton onClick={() => setPreview('trust')} />}
            >
              <F
                label="Frase 1"
                value={settings.productTrust1 ?? ''}
                onChange={v => set('productTrust1', v)}
                placeholder="Entrega local em Blumenau em até 1h"
              />
              <F
                label="Frase 2"
                value={settings.productTrust2 ?? ''}
                onChange={v => set('productTrust2', v)}
                placeholder="Frete para todo o Brasil com rastreio"
              />
              <F
                label="Frase 3"
                value={settings.productTrust3 ?? ''}
                onChange={v => set('productTrust3', v)}
                placeholder="Pagamento PIX com confirmação imediata"
                hint="Frase em branco: o site usa o exemplo. Só escreva o que a loja cumpre de verdade."
              />
            </Card>

            <GatewayFeesCard
              settings={settings}
              set={set}
              isAdmin={isAdmin}
              onReprice={async () => {
                const { res, data: out } = await callApi<{ products: number }>('/api/painel/precos-site', {
                  method: 'POST',
                });
                return res.ok
                  ? `Preços do site atualizados em ${out.products ?? 0} ${out.products === 1 ? 'produto' : 'produtos'}.`
                  : (out.error ?? 'Não deu para atualizar os preços agora. Tente de novo.');
              }}
            />
          </MaisOpcoes>
        </div>
      )}

      {/* ── ENTREGA ── */}
      {tab === 'entrega' && (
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

          <MaisOpcoes desc="Teste de pagamento, Uber, limite do frete grátis. Quase nunca precisa mexer.">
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
                    <p
                      className={`text-[18px] font-bold ${shippingLedger.balanceCents < 0 ? 'text-red-600' : 'text-ink'}`}
                    >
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
                    Frete grátis desligado agora: o prejuízo do caixa chegou no teto. O site já não anuncia frete
                    grátis. Para voltar, aumente o teto ou espere o saldo se recuperar.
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
                  Deixar na porta não combina com código nem assinatura: quando um dos dois vale para o pedido, o pacote
                  volta para a loja.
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
                Vale o maior dos dois. Exemplo: frete cobrado R$ 13, margem fixa R$ 5 e margem de 20% (R$ 2,60). Até R$
                18 o site chama sem perguntar, porque R$ 5 é mais que R$ 2,60.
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
                    O teste de pagamento ainda não está pronto, por isso o botão fica desligado. Peça para quem cuida do
                    site preparar.
                  </p>
                  <details className="mt-1">
                    <summary className="cursor-pointer underline underline-offset-2">
                      Detalhes para quem cuida do site
                    </summary>
                    <p className="mt-1">
                      A chave de teste (Dev Mode) da AbacatePay não chegou ao servidor. Rode a automação &ldquo;Infra ·
                      manutenção do Google Cloud&rdquo; no GitHub com &ldquo;Copiar a chave de teste da
                      AbacatePay&rdquo; marcado.
                    </p>
                  </details>
                </div>
              )}
              <Toggle
                label="Fazer pagamentos de teste"
                disabled={abacateTestKey === false && !settings.abacatePaySandboxMode}
                checked={!!settings.abacatePaySandboxMode}
                onChange={v => set('abacatePaySandboxMode', v)}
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
          </MaisOpcoes>
        </div>
      )}

      {/* ── NOTA FISCAL (admin only) ── */}
      {tab === 'fiscal' && isAdmin && (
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
              O responsável técnico da nota (obrigatório em SC) é contato@mikma.com.br, com o telefone da aba Minha
              loja: sem telefone a nota não sai.
            </Info>
            <Divider label="Reforma tributária: IBS e CBS do Simples" />
            <Info>
              A partir do início, toda nota leva o IBS e a CBS do Simples com as alíquotas efetivas abaixo. Elas mudam
              todo mês com o faturamento: cadastre o e-mail da contabilidade e ela mesma atualiza pelo link mensal. Sem
              nenhuma alíquota, as notas não saem depois do início.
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
      )}

      {/* ── EQUIPE (admin only) ── */}
      {tab === 'equipe' && isAdmin && (
        <div className="flex flex-col gap-5">
          <TeamPanel />
        </div>
      )}

      {/* Botão salvar fixo */}
      {/* No celular e no tablet a barra fixa só aparece com algo a salvar
          (antes "Nenhuma alteração" ocupava ~76px o tempo todo); no tablet
          ficava no fim de uma página de 2600px, agora fica fixa até o lg. */}
      {tab !== 'equipe' && (
        <div
          className={`${dirty || saved || saving || saveError || precosPendentes ? 'fixed' : 'hidden'} above-panel-tabbar right-0 left-0 z-30 animate-toast-in lg:relative lg:bottom-auto lg:mt-8 lg:block lg:animate-none`}
        >
          <div className="border-mist border-t bg-paper/95 px-4 py-3 backdrop-blur-md lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
            {saveError && (
              <p role="alert" className="mb-2 text-center text-[15px] leading-snug text-red-600 sm:text-[14px]">
                {saveError}
              </p>
            )}
            {/* O texto do botão muda para "Salvo", mas leitor de tela não lê troca de rótulo. */}
            <p role="status" className="sr-only">
              {saved ? 'Alterações salvas.' : ''}
            </p>
            <button
              onClick={handleSave}
              disabled={saving || (!dirty && !saved && !precosPendentes)}
              aria-busy={saving}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.99] disabled:opacity-50 disabled:active:scale-100 lg:h-14"
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  Salvando…
                </>
              ) : saved ? (
                'Salvo com sucesso!'
              ) : dirty ? (
                'Salvar alterações'
              ) : precosPendentes ? (
                'Atualizar preços do site'
              ) : (
                'Nenhuma alteração'
              )}
            </button>
            {/* Linha sempre presente: a barra não muda de altura ao salvar. */}
            <p
              aria-hidden="true"
              className={`mt-2 min-h-[1.25rem] text-center text-[15px] leading-5 font-semibold sm:text-[13px] ${saved && !dirty ? 'text-emerald-700 dark:text-emerald-400' : 'text-clay'}`}
            >
              {saving ? 'Salvando…' : dirty ? 'Você mudou algo e ainda não salvou.' : saved ? 'Salvo' : ''}
            </p>
          </div>
        </div>
      )}

      {/* Previews */}
      <PreviewModal open={preview === 'hero'} onClose={() => setPreview(null)} title="Banner principal" routeLabel="/">
        <HeroPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'featured'} onClose={() => setPreview(null)} title="Destaques" routeLabel="/">
        <FeaturedPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'cta'} onClose={() => setPreview(null)} title="Chamada final" routeLabel="/">
        <CtaPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'footer'} onClose={() => setPreview(null)} title="Rodapé" routeLabel="/">
        <FooterPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'sobre'} onClose={() => setPreview(null)} title="Sobre nós" routeLabel="/sobre">
        <SobrePreview s={settings} />
      </PreviewModal>
      <PreviewModal
        open={preview === 'trust'}
        onClose={() => setPreview(null)}
        title="Garantias do produto"
        routeLabel="/produtos/[produto]"
      >
        <ProductTrustPreview s={settings} />
      </PreviewModal>
      <PreviewModal
        open={preview === 'sizeguide'}
        onClose={() => setPreview(null)}
        title="Medidas da embalagem"
        routeLabel="/produtos/[produto]"
      >
        <SizeGuidePreview s={settings} />
      </PreviewModal>
    </div>
  );
}
