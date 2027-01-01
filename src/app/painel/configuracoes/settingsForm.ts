import { doc, setDoc } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { STORE_LINK_FIELDS, normalizeStoreLink, storeLinksError } from '@/lib/content/storeLinks';
import { db } from '@/lib/firebase/db';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { useFlash } from '@/lib/hooks/useFlash';
import { loadStoreSettings } from '@/lib/hooks/useStoreSettings';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { callApi } from '@/lib/platform/callApi';
import { QUEUED_TEXT, savedOrQueued } from '@/lib/platform/queuedWrite';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';
import { STORE_DEFAULTS, withStoreDefaults, type StoreSettings } from '@/lib/settings/storeSettings';
import { isValidCnpj, isValidPhone, isValidCep, onlyDigits } from '@/lib/shared/masks';

import { nfeSettingsError } from './nfeSettingsError';
import { TABS, TEAM_TAB, FISCAL_TAB, type Tab } from './tabs';

const PRICES_KEY = 'mikma-precos-pendentes';
const PRICES_LEFT = {
  message: 'Os preços do site ainda não mudaram',
  detail: 'O acréscimo foi salvo, mas falta tocar em "Atualizar preços do site".',
};

export type SetSetting = (field: keyof StoreSettings, value: string | number | boolean) => void;
export type PreviewId = 'hero' | 'featured' | 'cta' | 'footer' | 'sobre' | 'trust' | 'sizeguide';
export interface ShippingLedger {
  collectedCents: number;
  spentCents: number;
  balanceCents: number;
}

const ALL_TABS: Tab[] = ['loja', 'vitrine', 'produto', 'entrega', 'fiscal', 'equipe'];
/** Aba na URL (?aba=entrega), lida depois de montar. */
function readTabFromUrl(): Tab | null {
  const a = new URLSearchParams(window.location.search).get('aba');
  return ALL_TABS.includes(a as Tab) ? (a as Tab) : null;
}

// Estado da tela de configurações: carregar, saber o que mudou, salvar só
// a diferença e o atalho Ctrl+S. As abas só leem e chamam `set`.
export function useSettingsForm() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const visibleTabs = isAdmin ? [...TABS, FISCAL_TAB, TEAM_TAB] : TABS;
  const [settings, setSettings] = useState<StoreSettings>(STORE_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // "Salvo" fica 1,5 s na barra e ela some; antes a linha de aviso sumia
  // primeiro e a barra encolhia embaixo do dedo.
  const [saved, flashSaved] = useFlash(1500);
  const [saveError, setSaveError] = useState('');
  // Aba fica na URL: recarregar a página ou voltar de outra tela abre a
  // mesma aba (antes sempre voltava para Minha loja).
  const urlTab = useClientValue(readTabFromUrl, null);
  const [chosenTab, setChosenTab] = useState<Tab | null>(null);
  const wanted = chosenTab ?? urlTab ?? 'loja';
  const tab: Tab = visibleTabs.some(t => t.id === wanted) ? wanted : 'loja';
  const setTab = (next: Tab) => {
    setChosenTab(next);
    const url = new URL(window.location.href);
    if (next === 'loja') url.searchParams.delete('aba');
    else url.searchParams.set('aba', next);
    window.history.replaceState(window.history.state, '', url);
  };
  // Hora do último salvamento nesta visita: "Salvo às 14:32" fica no topo
  // depois que a barra de salvar some.
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [preview, setPreview] = useState<null | PreviewId>(null);
  const [shippingLedger, setShippingLedger] = useState<ShippingLedger | null>(null);
  const [recalculating, setRecalculating] = useState(false);

  // Último estado salvo: o salvamento grava só o que mudou. Mandar o
  // formulário inteiro incluía valores padrão de campos que nunca foram
  // gravados (ex.: desconto PIX), e as regras recusavam o vendedor.
  const savedRef = useRef<StoreSettings>(STORE_DEFAULTS);
  // Cópia em estado do último salvo, pra saber na tela se há mudança pendente.
  const [savedSnapshot, setSavedSnapshot] = useState<StoreSettings>(STORE_DEFAULTS);
  const [loadError, setLoadError] = useState(false);
  const dirty = JSON.stringify(settings) !== JSON.stringify(savedSnapshot);

  // Acréscimo gravado mas preços do site ainda não refeitos. Guardado no
  // aparelho: quem saía antes de terminar voltava e nada estava pendente.
  const [pricesPending, setPending] = useState(() => readLocal(PRICES_KEY) === '1');
  const setPricesPending = (on: boolean) => {
    writeLocal(PRICES_KEY, on ? '1' : '');
    setPending(on);
  };

  // Avisa antes de sair com mudanças não salvas: fechar a aba e também
  // navegar pela barra de baixo ou pelo menu (só beforeunload não pegava).
  useUnsavedGuard((dirty || pricesPending) && !saving, dirty ? undefined : PRICES_LEFT);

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
  useEffect(() => {
    if (!user) return;
    callApi<ShippingLedger>('/api/painel/shipping-ledger')
      .then(({ res, data }) => {
        if (res.ok) setShippingLedger(data as ShippingLedger);
      })
      .catch(() => {});
  }, [user]);
  const recalculateBox = () => {
    setRecalculating(true);
    callApi<ShippingLedger>('/api/painel/shipping-ledger', { method: 'POST' })
      .then(({ res, data }) => {
        if (res.ok) setShippingLedger(data as ShippingLedger);
      })
      .catch(() => {})
      .finally(() => setRecalculating(false));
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
  const set: SetSetting = (field, value) => setSettings(s => ({ ...s, [field]: value }));

  const handleSave = async () => {
    if (saving) return; // botão com aria-disabled enquanto salva
    // CEP da loja alimenta a cotação de frete (origem do envio) -
    // um CEP incompleto aqui só quebra na hora de despachar um pedido,
    // bem mais tarde e mais difícil de diagnosticar. Bloqueia antes.
    if (settings.storeCep && !isValidCep(settings.storeCep)) {
      setSaveError('CEP da loja incompleto, confira antes de salvar.');
      return;
    }
    if (settings.originCep && !isValidCep(settings.originCep)) {
      setSaveError('CEP de onde saem os pedidos (em Entrega) incompleto, confira antes de salvar.');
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
    const nfeError = nfeSettingsError(settings);
    if (nfeError) {
      setSaveError(nfeError);
      return;
    }
    // Links da loja: só https e o domínio esperado (a regra do Firestore
    // confere igual). Confere só o que mudou, como a regra.
    const toSave: StoreSettings = { ...settings };
    for (const f of STORE_LINK_FIELDS) toSave[f] = normalizeStoreLink(String(settings[f] ?? ''));
    const linkError = storeLinksError(
      Object.fromEntries(STORE_LINK_FIELDS.filter(f => toSave[f] !== savedRef.current[f]).map(f => [f, toSave[f]])),
    );
    if (linkError) {
      setSaveError(linkError);
      return;
    }
    setSaveError('');
    if (STORE_LINK_FIELDS.some(f => toSave[f] !== settings[f])) setSettings(toSave);
    const changed = Object.fromEntries(
      Object.entries(toSave).filter(
        ([k, v]) => JSON.stringify(v) !== JSON.stringify(savedRef.current[k as keyof StoreSettings]),
      ),
    );
    const surchargeChanged = [
      'sitePriceMarkupPct',
      'sitePriceRounding',
      'abacateFeePixCents',
      'abacateFeePixInPrice',
    ].some(k => k in changed);
    if (Object.keys(changed).length === 0 && !pricesPending) {
      flashSaved();
      return;
    }
    setSaving(true);
    try {
      if (Object.keys(changed).length > 0) {
        // Marcado antes de gravar: app fechado no meio deixava o acréscimo
        // novo com os preços antigos, sem aviso.
        if (surchargeChanged) writeLocal(PRICES_KEY, '1');
        const how = await savedOrQueued(setDoc(doc(db, 'settings', 'store'), changed, { merge: true }));
        savedRef.current = toSave;
        setSavedSnapshot(toSave);
        if (how === 'queued') {
          if (surchargeChanged) setPricesPending(true);
          setSaving(false);
          setSaveError(QUEUED_TEXT);
          return;
        }
      }
      // Acréscimo mudou: refaz o preço do site de todos os produtos. Se
      // falhar, o próximo "Salvar" tenta de novo: antes o acréscimo já
      // estava gravado, nada mudava no formulário e o salvar não refazia
      // os preços, apesar do aviso dizer "Salve de novo".
      if (surchargeChanged || pricesPending) {
        setPriceMsg('');
        // Fechou o app no meio: continua pendente ao voltar.
        writeLocal(PRICES_KEY, '1');
        const out = await callApi<{ products: number }>('/api/painel/precos-site', { method: 'POST' }).catch(
          () => null,
        );
        setPricesPending(!out?.res.ok);
        setPriceMsg(
          out?.res.ok
            ? `Preços do site atualizados em ${out.data.products ?? 0} ${out.data.products === 1 ? 'produto' : 'produtos'}.`
            : 'O acréscimo foi salvo, mas os preços do site não foram atualizados. Toque em "Atualizar preços do site" para tentar de novo.',
        );
      }
    } catch (err) {
      console.error('[configuracoes] falha ao salvar', err);
      if (surchargeChanged && !pricesPending) writeLocal(PRICES_KEY, '');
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
    setSavedAt(new Date());
    flashSaved();
  };

  // Ctrl+S (⌘+S no Mac) salva, como em qualquer editor. Antes abria o
  // "Salvar página como" do navegador, a reação que os dedos já têm.
  const saveShortcut = useRef<() => void>(() => {});
  useEffect(() => {
    saveShortcut.current = () => {
      if (tab !== 'equipe' && !saving && (dirty || pricesPending)) void handleSave();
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
  return {
    user,
    isAdmin,
    visibleTabs,
    settings,
    set,
    loading,
    loadError,
    saving,
    saved,
    savedAt,
    saveError,
    tab,
    setTab,
    preview,
    setPreview,
    shippingLedger,
    recalculando: recalculating,
    recalcularCaixa: recalculateBox,
    abacateTestKey,
    priceMsg,
    precosPendentes: pricesPending,
    dirty,
    handleSave,
  };
}
