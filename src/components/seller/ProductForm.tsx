'use client';

/**
 * Cadastro de produto — v2.
 *
 * Redesenhado em cima da estrutura real dos dados: o SKU de cada variação
 * é gerado só por tamanho+tecido (ver makeVariantId), ou seja, um produto
 * SEMPRE tem um único tamanho, e cada tecido tem exatamente uma cor. O
 * form antigo escondia isso e tratava tamanho como algo por-variação,
 * obrigando a redigitar o mesmo tamanho pra cada tecido/cor adicionado.
 *
 * Mudanças principais:
 * 1. Tamanho é campo único do produto (não mais repetido por variação).
 * 2. Tecido é sempre malha 100% algodão: o produto novo já vem com a linha
 *    (cor + estoque) pronta, sem escolher tecido.
 * 3. "Duplicar produto existente" — começa o cadastro a partir de um
 *    produto parecido (nome, categoria, tamanho, tecidos, peso, specs).
 * 4. Rascunho automático (localStorage) só pra criação de produto novo,
 *    recuperável se a aba fechar ou a página recarregar sem querer.
 * 5. Barra de ação fixa (sempre visível) + atalho Ctrl/Cmd+Enter salva.
 * 6. Produto novo é um passo a passo (Fotos → O que é → Nome e preço →
 *    Conferir) e termina numa tela de sucesso; a edição é uma página só.
 */

import { useState, useEffect, useRef } from 'react';
import { parseBRL, centsToInput, maskBRL } from '@/lib/parseBRL';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  doc,
  updateDoc,
  serverTimestamp,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  collection,
  query,
  where,
  limit as fbLimit,
  getDocs,
  type DocumentReference,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { db } from '@/lib/firebase/db';
import { storage } from '@/lib/firebase/storage';
import type { Product } from '@/types';
import { productInternalPath, savedStorePrice } from '@/lib/productInternal';
import { loadInternalStorePrices } from '@/lib/productInternalClient';
import { hexToColorName, sampleDominantColor, TEXTILE_COLORS } from '@/lib/colorNames';
import { colorKey, formatColorName, matchColorName, sortBySimilarity } from '@/lib/colorNameMatch';
import { ColorNameField, type ColorCheck } from './ColorNameField';
import { PhotoCaptureModal } from './PhotoCaptureModal';
import { siteRuleFrom, sitePriceCents, type SitePriceRule } from '@/lib/sitePrice';
import {
  CATEGORIES,
  SIZES,
  SIZE_LABEL,
  FABRICS,
  FABRIC_LABEL,
  DEFAULT_COMPOSITION,
  suggestProductName,
  suggestProductDescription,
  type Size,
} from '@/lib/productOptions';
import { callApi } from '@/lib/callApi';
import { variacoesRemovidas, type EstoqueVariacao } from '@/lib/variacoesRemovidas';
import { formatProductName } from '@/lib/textFormat';
import { formatCurrency } from '@/lib/utils/format';
import { BrandLogo } from '@/components/BrandLogo';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuth } from '@/lib/auth/AuthContext';
import { getStaffPrefs, setStaffPref } from '@/lib/staffPrefs';
import { getDoc } from 'firebase/firestore';
import { STORE_DEFAULTS, type StoreSettings } from '@/lib/store-settings';
import { IconAlert } from '@/components/ui/Icon';
import { Stepper } from '@/components/ui/Stepper';
import { PRODUCT_DRAFT_KEY } from '@/lib/productDraft';
import { vibrate } from '@/lib/haptics';
import { staffActor } from '@/lib/staffActor';
import { Checkbox } from '@/components/ui/Checkbox';

// Rolagem suave só para quem não pediu menos movimento no aparelho.
const suave = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

// id do campo da cor: o nome do tecido tem espaços ("Percal 200 fios"), e id com espaço é inválido.
const colorFieldId = (fabric: string) => `prod-cor-${fabric.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`;

// Carregados só quando abertos de verdade — DefaultWeightsModal e DuplicateProductModal não são usados na maioria
// das visitas à tela (a maior parte dos cadastros nem chega a abrir
// esses popups). Em celular Android de entrada, cada KB de JS executado
// no carregamento inicial conta; adiar isso pra quando a pessoa realmente
// clica deixa a tela principal do cadastro pronta mais rápido.
const DefaultWeightsModal = dynamic(() => import('./DefaultWeightsModal').then(m => m.DefaultWeightsModal), {
  ssr: false,
});
const DuplicateProductModal = dynamic(() => import('./DuplicateProductModal').then(m => m.DuplicateProductModal), {
  ssr: false,
});

type Props = {
  initial?: Partial<Product> & { id?: string };
};

function makeVariantId(size: string, fabric: string) {
  // SKU usa apenas size+fabric, cor não inclusa para evitar quebrar inventário ao trocar foto
  return `${size}_${fabric}`.toLowerCase().replace(/\s+/g, '_');
}

type ImgEntry = { dataUrl: string; blob?: Blob; url?: string };
type FabricRow = { fabric: string; color: string; colorName: string; qty: number };

const DRAFT_KEY = PRODUCT_DRAFT_KEY;

type DraftShape = {
  name: string;
  nameEditedManually: boolean;
  description: string;
  price: string;
  category: string;
  size: Size;
  fronhaCount: number;
  tags: string;
  active: boolean;
  yarnCount: string;
  composition: string;
  weightGsm: string;
  certifications: string;
  specsOpen: boolean;
  weightKg: string;
  weightEditedManually: boolean;
  weightTypedByHand: boolean;
  images: string[]; // só dataUrl, blob é reconstruído a partir daqui
  rows: FabricRow[];
  savedAt: number;
};

const defaultFronhas = (size: string) => (size === 'solteiro' || size === 'berco' ? 1 : 2);

/* ───────────────────────────── Seção wrapper ───────────────────────────── */

function FormSection({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-baseline gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-paper sm:h-5 sm:w-5 sm:text-[10px]">
          {step}
        </span>
        <h2 className="text-[17px] font-bold text-ink sm:text-[13px] sm:tracking-[0.02em]">{title}</h2>
      </div>
      {hint && <p className="-mt-2 ml-0 text-[15px] text-mid sm:ml-[30px] sm:text-[13.5px]">{hint}</p>}
      <div className="ml-0 flex flex-col gap-4 sm:ml-[30px]">{children}</div>
    </section>
  );
}

/* ───────────────────────────── Form principal ──────────────────────────── */

export default function ProductForm({ initial }: Props) {
  const router = useRouter();
  const { user } = useAuth();
  const isEdit = !!initial?.id;
  // Edição sem salvar pergunta antes de sair pela barra de baixo ou pelo
  // menu. Produto novo não precisa: o rascunho fica salvo no aparelho.
  const [touched, setTouched] = useState(false);
  // Na fase de "bolha", depois do onChange do campo: na fase de captura o
  // re-render vinha antes e o React devolvia o valor antigo ao campo (o
  // primeiro caractere digitado no formulário sumia).
  const markTouched = () => {
    if (!touched) setTouched(true);
  };

  const [name, setName] = useState(initial?.name ?? '');
  const [nameEditedManually, setNameEditedManually] = useState(isEdit);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [price, setPrice] = useState(initial?.price ? centsToInput(initial.storePrice ?? initial.price) : '');
  // Acréscimo do site (Configurações): o campo é o preço da loja física.
  const [priceRule, setPriceRule] = useState<SitePriceRule>({ pct: 0, rounding: 'exato', feeCents: 0 });
  useEffect(() => {
    getDoc(doc(db, 'settings', 'store'))
      .then(snap => {
        const d = snap.data();
        if (d) setPriceRule(siteRuleFrom(d));
      })
      .catch(() => {});
  }, []);
  const [category, setCategory] = useState(initial?.category ?? CATEGORIES[0]);
  const [tags, setTags] = useState(initial?.tags?.join(', ') ?? '');
  const [active, setActive] = useState(initial?.active ?? true);

  // ── Tamanho: campo único do produto (não mais por variação) ──
  // Detecta se um produto legado tem variações de tamanhos diferentes
  // (não deveria existir, dado que o SKU já é size+fabric, mas se existir
  // por algum motivo, avisa que salvar vai unificar tudo pro tamanho
  // escolhido abaixo).
  const initialSizes = new Set((initial?.variants ?? []).map(v => v.size));
  const [size, setSize] = useState<Size>((initial?.variants?.[0]?.size as Size) ?? SIZES[0]);
  const hasMixedLegacySizes = isEdit && initialSizes.size > 1;

  // Fronhas do Jogo de Cama: segue o tamanho (berço e solteiro vêm com 1,
  // o resto com 2) até alguém mudar à mão em "Mudar".
  const [fronhaOverride, setFronhaOverride] = useState<number | null>(
    initial?.fronhaCount && initial.fronhaCount !== defaultFronhas(size) ? initial.fronhaCount : null,
  );
  const fronhaCount = fronhaOverride ?? defaultFronhas(size);
  const setFronhaCount = (n: number) => setFronhaOverride(n);
  const [fronhaOpen, setFronhaOpen] = useState(fronhaOverride !== null);

  // ── Sugestão de preço: tira a maior dúvida de quem não é do ramo ──
  // "quanto eu cobro?" — olha produtos parecidos (mesma categoria, de
  // preferência mesmo tamanho) já cadastrados e sugere a média. Só uma
  // sugestão clicável, nunca preenche sozinho — preço é decisão de
  // negócio, não algo pra automatizar sem confirmação.
  const [suggestionState, setPriceSuggestion] = useState<number | null>(null);
  const priceSuggestion = isEdit || !category ? null : suggestionState;
  useEffect(() => {
    if (isEdit || !category) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        // Só filtro de igualdade (categoria), sem orderBy misto — não
        // precisa de índice composto novo no Firestore.
        const snap = await getDocs(query(collection(db, 'products'), where('category', '==', category), fbLimit(40)));
        if (cancelled) return;
        // Preço da loja física: no interno de cada produto (lib/productInternal).
        const internal = await loadInternalStorePrices(snap.docs.map(d => d.id));
        if (cancelled) return;
        const sameSizePrices: number[] = [];
        const anyPrices: number[] = [];
        snap.forEach(d => {
          const data = d.data();
          const base = savedStorePrice(data, internal.get(d.id)) ?? data.price;
          if (typeof base !== 'number' || base <= 0) return;
          anyPrices.push(base);
          if (data.variants?.[0]?.size === size) sameSizePrices.push(base);
        });
        const pool = sameSizePrices.length > 0 ? sameSizePrices : anyPrices;
        if (pool.length === 0) {
          setPriceSuggestion(null);
          return;
        }
        setPriceSuggestion(Math.round(pool.reduce((a, b) => a + b, 0) / pool.length));
      } catch {
        if (!cancelled) setPriceSuggestion(null);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [category, size, isEdit]);

  const [yarnCount, setYarnCount] = useState(initial?.yarnCount ?? '');
  useEffect(() => {
    if (isEdit || !user) return;
    getStaffPrefs(user.uid)
      .then(prefs => {
        if (prefs.lastYarnCount) setYarnCount(prefs.lastYarnCount);
        // Pré-carrega categoria, tamanho e tecidos do último produto
        // cadastrado por essa pessoa — não só dentro do mesmo lote (isso já
        // existia via "cadastrar outro"), mas também ao abrir a tela do
        // zero em outro dia. A maioria de quem cadastra em volume trabalha
        // em rajadas do mesmo tipo de produto, então começar já perto do
        // que a pessoa provavelmente quer poupa a repetição inteira dessas
        // escolhas — só ajusta o que muda (foto, nome, preço, cor).
        if (prefs.lastCategory && (CATEGORIES as readonly string[]).includes(prefs.lastCategory)) {
          setCategory(prefs.lastCategory as (typeof CATEGORIES)[number]);
        }
        if (prefs.lastSize && (SIZES as readonly string[]).includes(prefs.lastSize)) {
          setSize(prefs.lastSize as Size);
        }
      })
      .catch(() => {});
  }, [isEdit, user]);

  // Produto novo já sai com a composição (todo produto é malha 100% algodão).
  const [composition, setComposition] = useState(initial?.composition ?? (isEdit ? '' : DEFAULT_COMPOSITION));
  const [weightGsm, setWeightGsm] = useState(initial?.weightGsm ? String(initial.weightGsm) : '');
  const [certifications, setCertifications] = useState(initial?.certifications?.join(', ') ?? '');
  const [moreOpen, setMoreOpen] = useState(false);
  const [specsOpen, setSpecsOpen] = useState(
    !!(initial?.yarnCount || initial?.composition || initial?.weightGsm || initial?.certifications?.length),
  );

  // ── Peso: auto-preenchido pelo tamanho selecionado (padrão configurável) ──
  // weightEditedManually trava o auto-preenchimento (usado tanto quando o
  // peso veio de uma FONTE — produto existente sendo editado, ou copiado
  // via "duplicar" — quanto quando a pessoa digitou o valor na mão).
  // weightTypedByHand distingue os dois casos: só fica true quando alguém
  // realmente digita no campo. Isso importa porque, ao trocar o tamanho de
  // propósito depois de carregar/copiar um peso de origem, faz sentido
  // voltar a seguir o padrão do tamanho novo — mas se a pessoa digitou o
  // peso na mão, esse valor é respeitado pra sempre, não importa o que
  // aconteça com o tamanho depois.
  const initialSizeForWeight = useRef<Size>((initial?.variants?.[0]?.size as Size) ?? SIZES[0]).current;
  const [weightKg, setWeightKg] = useState(initial?.weightKg ? String(initial.weightKg) : '');
  const [weightEditedManually, setWeightEditedManually] = useState(isEdit || !!initial?.weightKg);
  const [weightTypedByHand, setWeightTypedByHand] = useState(false);
  const [justAutoUpdatedWeight, setJustAutoUpdatedWeight] = useState(false);
  const [defaultWeightsBySize, setDefaultWeightsBySize] = useState<StoreSettings['defaultWeightsBySize']>(
    STORE_DEFAULTS.defaultWeightsBySize,
  );
  const [weightsModalOpen, setWeightsModalOpen] = useState(false);
  useEffect(() => {
    getDoc(doc(db, 'settings', 'store'))
      .then(snap => {
        const data = snap.exists() ? snap.data() : {};
        if (data.defaultWeightsBySize)
          setDefaultWeightsBySize({ ...STORE_DEFAULTS.defaultWeightsBySize, ...data.defaultWeightsBySize });
      })
      .catch(() => {});
  }, []);
  // Trocar o tamanho de propósito, com um peso que veio de origem (não
  // digitado), destrava o auto-preenchimento pro tamanho novo — sem isso,
  // duplicar um produto ou editar um já existente e depois mudar o
  // tamanho deixava o peso preso pra sempre no valor antigo.
  useEffect(() => {
    if (weightEditedManually && !weightTypedByHand && size !== initialSizeForWeight) {
      setWeightEditedManually(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);
  useEffect(() => {
    if (weightEditedManually) return;
    const suggested = defaultWeightsBySize[size as keyof typeof defaultWeightsBySize];
    if (!suggested) return;
    // Preenchimento automático com destaque de 900 ms, encadeado com o
    // effect acima (tamanho trocado destrava o peso): fica no effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWeightKg(String(suggested));
    setJustAutoUpdatedWeight(true);
    const t = setTimeout(() => setJustAutoUpdatedWeight(false), 900);
    return () => clearTimeout(t);
  }, [size, weightEditedManually, defaultWeightsBySize]);

  const [images, setImages] = useState<ImgEntry[]>((initial?.images ?? []).map(url => ({ dataUrl: url, url })));
  const [removedUrls, setRemovedUrls] = useState<string[]>([]);

  // ── Tecidos: chips de múltipla seleção. Marcar um tecido cria a linha
  // (fabric+color+qty) na hora; desmarcar remove — mas guarda a cor/qty
  // que a pessoa já tinha digitado (qtyMemory) caso marque de novo.
  const initialRows: FabricRow[] = (initial?.variants ?? []).map(v => ({
    fabric: v.fabric ?? FABRICS[0],
    color: v.color || '#E8DCC8',
    colorName: v.colorName || hexToColorName(v.color || '#E8DCC8'),
    qty: 0,
  }));
  // Produto novo já começa com a única linha (malha): ninguém precisa
  // escolher tecido, só a cor e o estoque.
  const [rows, setRows] = useState<FabricRow[]>(() =>
    initialRows.length > 0 || isEdit ? initialRows : [{ fabric: FABRICS[0], color: '#E8DCC8', colorName: '', qty: 1 }],
  );

  // ID das variações que JÁ existem: produtos publicados a partir de
  // rascunho/CSV usam "v1", não o `${tamanho}_${tecido}` deste formulário.
  // Sem reaproveitar o ID, abrir um desses produtos marcava a variação como
  // "removida" e salvar apagava o estoque dela (criando outra zerada).
  const [existingVariantIds] = useState(
    () => new Map((initial?.variants ?? []).map(v => [`${v.size}|${v.fabric ?? FABRICS[0]}`, v.id])),
  );
  const variantIdFor = (s: string, fabric: string) =>
    existingVariantIds.get(`${s}|${fabric}`) ?? makeVariantId(s, fabric);
  const rowMemory = useRef<Map<string, FabricRow>>(new Map(initialRows.map(r => [r.fabric, r])));

  function toggleFabric(fabric: string) {
    vibrate();
    setRows(prev => {
      const exists = prev.some(r => r.fabric === fabric);
      if (exists) {
        // Guarda o estado atual antes de remover, pra devolver se marcar de novo
        const row = prev.find(r => r.fabric === fabric);
        if (row) rowMemory.current.set(fabric, row);
        return prev.filter(r => r.fabric !== fabric);
      }
      const remembered = rowMemory.current.get(fabric);
      const fallbackHex = '#E8DCC8';
      const newRow: FabricRow = remembered ?? {
        fabric,
        color: fallbackHex,
        colorName: '',
        qty: 1,
      };
      // Se não tinha memória (tecido novo pra essa sessão) e já existe
      // foto, tenta adivinhar a cor sozinho a partir da capa — a pessoa
      // não precisa saber que existe um jeito de "pegar cor da foto",
      // já vem pronto, só ajusta se não bater.
      if (!remembered && images[0]) {
        sampleDominantColor(images[0].dataUrl)
          .then(hex => {
            if (!hex) return;
            setRows(cur => cur.map(r => (r.fabric === fabric && r.color === fallbackHex ? { ...r, color: hex } : r)));
          })
          .catch(() => {});
      }
      return [...prev, newRow];
    });
  }

  function updateRow(fabric: string, patch: Partial<FabricRow>) {
    setRows(prev => prev.map(r => (r.fabric === fabric ? { ...r, ...patch } : r)));
  }
  // A cor é escrita por quem cadastra: sem nome, o produto não sai.
  const colorUnchosen = rows.some(r => !r.colorName.trim());

  // ── Conferência do nome da cor contra as cores que a loja já usa ──
  // Evita a mesma cor escrita de jeitos diferentes ("azul marinho",
  // "Azul Marinho", "Azul marinhoo") virar cores diferentes na loja.
  const [storeColors, setStoreColors] = useState<string[] | null>(null);
  useEffect(() => {
    getDocs(query(collection(db, 'products'), fbLimit(500)))
      .then(snap => {
        const byKey = new Map<string, string>();
        snap.forEach(d => {
          if (d.id === initial?.id) return;
          for (const v of (d.data().variants ?? []) as { colorName?: string }[]) {
            const n = v.colorName?.trim();
            if (n && !byKey.has(colorKey(n))) byKey.set(colorKey(n), formatColorName(n));
          }
        });
        setStoreColors([...byKey.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')));
      })
      .catch(() => setStoreColors(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [keptTypos, setKeptTypos] = useState<Set<string>>(new Set());
  const [confirmedNew, setConfirmedNew] = useState<Set<string>>(new Set());
  const initialColorKeys = useRef(new Set((initial?.variants ?? []).map(v => colorKey(v.colorName ?? '')))).current;
  const paletteNames = TEXTILE_COLORS.map(c => c.name);

  function checkColor(colorName: string): ColorCheck {
    if (!colorName.trim()) return { state: 'empty' };
    const key = colorKey(colorName);
    // Sem a lista da loja (carregando ou sem rede) não trava o cadastro;
    // na edição, a cor que o produto já tinha não é questionada.
    if (!storeColors || initialColorKeys.has(key)) return { state: 'ok' };
    const m = matchColorName(colorName, storeColors);
    if (m.kind === 'same') return { state: 'existing', name: m.name };
    if (m.kind === 'typo' && !keptTypos.has(key)) return { state: 'typo', name: m.name };
    if (confirmedNew.has(key)) return { state: 'ok' };
    const p = matchColorName(colorName, paletteNames);
    const spelling = p.kind === 'typo' ? p.name : undefined;
    return { state: 'new', spelling };
  }
  const colorChecks = rows.map(r => checkColor(r.colorName));
  const colorPending = colorChecks.find(c => c.state === 'typo' || c.state === 'new') ?? null;
  const colorPendingMsg =
    colorPending?.state === 'typo'
      ? `Confira a cor: você quis dizer ${colorPending.name}?`
      : 'Confirme se é uma cor nova ou escolha uma das cores da loja.';
  // Nome final gravado: o da loja quando é a mesma cor, senão padronizado.
  function finalColorName(colorName: string): string {
    const c = checkColor(colorName);
    return c.state === 'existing' ? c.name : formatColorName(colorName);
  }

  const [showCamera, setShowCamera] = useState(false);
  const [saving, setSaving] = useState(false);
  useUnsavedGuard(isEdit && touched && !saving, { detail: 'As alterações deste produto ainda não foram salvas.' });
  const [error, setError] = useState('');
  // Produto novo é um passo a passo (uma etapa por tela, no celular é o que
  // menos confunde); a edição continua numa página só.
  const WIZARD_STEPS = ['Fotos', 'O que é', 'Nome e preço', 'Conferir'] as const;
  const [wizardStep, setWizardStep] = useState(1);
  const [created, setCreated] = useState<{ id: string; name: string; active: boolean } | null>(null);
  // Erro de preenchimento mostrado JUNTO do campo (e na barra de salvar):
  // antes só aparecia no topo da página, fora da tela, e parecia que o
  // botão não fazia nada.
  type FieldKey = 'fotos' | 'nome' | 'preco' | 'peso' | 'cor';
  const [fieldError, setFieldError] = useState<{ field: FieldKey; msg: string } | null>(null);
  const fieldErr = (field: FieldKey) =>
    fieldError?.field === field ? (
      <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[15px] font-medium text-red-600 sm:text-[12px]">
        <IconAlert size={15} className="shrink-0" />
        {fieldError.msg}
      </p>
    ) : null;

  const [existingSkus, setExistingSkus] = useState<
    Record<string, { quantity: number; reserved: number; color?: string; colorName?: string }>
  >({});
  useEffect(() => {
    if (!isEdit || !initial?.id) return;
    const productId = initial.id;
    getDocs(query(collection(db, 'inventory'), where('productId', '==', productId)))
      .then(snap => {
        const map: Record<string, { quantity: number; reserved: number; color?: string; colorName?: string }> = {};
        snap.forEach(d => {
          const data = d.data();
          map[d.id] = {
            quantity: data.quantity ?? 0,
            reserved: data.reserved ?? 0,
            color: data.variant?.color,
            colorName: data.variant?.colorName,
          };
        });
        setExistingSkus(map);
      })
      .catch(() => {});
  }, [isEdit, initial?.id]);

  const currentNameSuggestion = suggestProductName({
    category: category as (typeof CATEGORIES)[number],
    size,
    fronhaCount: category === 'Jogos de cama' ? fronhaCount : undefined,
  });

  const [justAutoUpdated, setJustAutoUpdated] = useState(false);
  useEffect(() => {
    if (nameEditedManually) return;
    // Nome sugerido entra com destaque de 900 ms (mesmo padrão do peso).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(currentNameSuggestion);
    setJustAutoUpdated(true);
    const t = setTimeout(() => setJustAutoUpdated(false), 900);
    return () => clearTimeout(t);
  }, [currentNameSuggestion, nameEditedManually]);

  /* ───────────────────────── Rascunho automático ───────────────────────── */
  // Só pra criação de produto novo (edição sempre parte do doc real, não
  // faz sentido "recuperar rascunho" ali). Salva com debounce no
  // localStorage, oferece recuperar ao abrir a tela em branco, e apaga ao
  // salvar com sucesso ou ao descartar explicitamente.
  const [draftBannerDismissed, setDraftBannerDismissed] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<DraftShape | null>(null);
  const draftRestoredRef = useRef(false);
  const autoRestoreRef = useRef(false);
  useEffect(() => {
    if (pendingDraft && autoRestoreRef.current) {
      autoRestoreRef.current = false;
      void restoreDraft();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft]);

  useEffect(() => {
    if (isEdit) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      // localStorage só existe no navegador; lido uma vez ao abrir.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setPendingDraft(JSON.parse(raw));
    } catch {
      /* localStorage indisponível ou JSON corrompido, ignora */
    }
    if (new URLSearchParams(window.location.search).has('continuar')) autoRestoreRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function restoreDraft() {
    if (!pendingDraft) return;
    const d = pendingDraft;
    setName(d.name);
    setNameEditedManually(d.nameEditedManually);
    setDescription(d.description);
    setPrice(d.price);
    setCategory(d.category as (typeof CATEGORIES)[number]);
    setSize(d.size);
    setFronhaCount(d.fronhaCount);
    setTags(d.tags);
    setActive(d.active);
    setYarnCount(d.yarnCount);
    setComposition(d.composition);
    setWeightGsm(d.weightGsm);
    setCertifications(d.certifications);
    setSpecsOpen(d.specsOpen);
    setWeightKg(d.weightKg);
    setWeightEditedManually(d.weightEditedManually);
    setWeightTypedByHand(d.weightTypedByHand);
    setRows(d.rows);
    // dataURL -> Blob de novo, pra poder subir pro Storage no submit
    // Decodifica na mão: fetch(data:...) é bloqueado pela CSP (connect-src)
    // e as fotos do rascunho sumiam ao recuperar.
    const restoredImages = d.images.map(dataUrl => {
      try {
        return { dataUrl, blob: dataUrlToBlob(dataUrl) } as ImgEntry;
      } catch {
        return null;
      }
    });
    setImages(restoredImages.filter((i): i is ImgEntry => !!i));
    draftRestoredRef.current = true;
    setPendingDraft(null);
    setDraftBannerDismissed(true);
  }

  function discardDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignora */
    }
    setPendingDraft(null);
    setDraftBannerDismissed(true);
  }

  // Autosave com debounce — não salva enquanto o banner de "recuperar
  // rascunho anterior" ainda não foi resolvido (evita sobrescrever o
  // rascunho antigo antes da pessoa decidir usá-lo ou não).
  useEffect(() => {
    if (isEdit || (pendingDraft && !draftRestoredRef.current)) return;
    // Só conta o que a pessoa fez: o nome sugerido e a linha de cor que já
    // vêm prontos não são "cadastro pela metade".
    const hasContent = (nameEditedManually && name) || description || price || images.length > 0;
    if (!hasContent || created) return;
    const t = setTimeout(() => {
      const draft: DraftShape = {
        name,
        nameEditedManually,
        description,
        price,
        category,
        size,
        fronhaCount,
        tags,
        active,
        yarnCount,
        composition,
        weightGsm,
        certifications,
        specsOpen,
        weightKg,
        weightEditedManually,
        weightTypedByHand,
        images: images.map(i => i.dataUrl),
        rows,
        savedAt: Date.now(),
      };
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        /* quota cheia ou indisponível, ignora silenciosamente */
      }
    }, 600);
    return () => clearTimeout(t);
  }, [
    isEdit,
    pendingDraft,
    name,
    nameEditedManually,
    description,
    price,
    category,
    size,
    fronhaCount,
    tags,
    active,
    yarnCount,
    composition,
    weightGsm,
    certifications,
    specsOpen,
    weightKg,
    weightEditedManually,
    weightTypedByHand,
    images,
    rows,
    created,
  ]);

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignora */
    }
  }

  /* ─────────────────────── Duplicar produto existente ──────────────────── */
  const [duplicateModalOpen, setDuplicateModalOpen] = useState(false);
  function applyDuplicateSource(p: Product) {
    setName(p.name + ' (cópia)');
    setNameEditedManually(true);
    setDescription(p.description ?? '');
    setPrice(p.price ? centsToInput(p.storePrice ?? p.price) : '');
    setCategory((p.category as (typeof CATEGORIES)[number]) ?? CATEGORIES[0]);
    if (p.variants?.[0]?.size) setSize(p.variants[0].size as Size);
    if (p.fronhaCount) setFronhaCount(p.fronhaCount);
    setTags(p.tags?.join(', ') ?? '');
    setYarnCount(p.yarnCount ?? '');
    setComposition(p.composition ?? '');
    setWeightGsm(p.weightGsm ? String(p.weightGsm) : '');
    setCertifications(p.certifications?.join(', ') ?? '');
    setSpecsOpen(!!(p.yarnCount || p.composition || p.weightGsm || p.certifications?.length));
    if (p.weightKg) {
      setWeightKg(String(p.weightKg));
      setWeightEditedManually(true);
    }
    // Copia os tecidos (linhas), mas NUNCA fotos/cor/estoque — cada produto
    // novo tem lote e fotos próprios, mesmo partindo de um "parecido".
    const newRows: FabricRow[] = (p.variants ?? []).map(v => ({
      fabric: v.fabric ?? FABRICS[0],
      color: '#E8DCC8',
      colorName: '',
      qty: 1,
    }));
    setRows(newRows);
    rowMemory.current = new Map(newRows.map(r => [r.fabric, r]));
    setDuplicateModalOpen(false);
  }

  const priceInputRef = useRef<HTMLInputElement>(null);
  function handlePhotosCaptured(photos: { dataUrl: string; blob: Blob }[]) {
    const isFirstPhoto = images.length === 0;
    setImages(prev => [...prev, ...photos]);
    if (isFirstPhoto) {
      // Tecidos pré-carregados do cadastro anterior (via staffPrefs) já
      // viram linha antes de existir qualquer foto, então a detecção
      // automática de cor (que só dispara ao marcar um tecido novo) nunca
      // rodou pra eles. Agora que a primeira foto chegou, tenta de novo
      // pra qualquer linha que ainda esteja na cor placeholder — sem isso,
      // o cadastro mais comum (categoria/tamanho/tecidos repetidos) nunca
      // se beneficiaria da cor automática.
      const cover = photos[0]?.dataUrl;
      if (cover) {
        const stillPlaceholder = new Set(rows.filter(r => r.color === '#E8DCC8').map(r => r.fabric));
        if (stillPlaceholder.size > 0) {
          sampleDominantColor(cover)
            .then(hex => {
              if (!hex) return;
              setRows(cur => cur.map(r => (stillPlaceholder.has(r.fabric) ? { ...r, color: hex } : r)));
            })
            .catch(() => {});
        }
      }
      // Depois da(s) primeira(s) foto(s), leva direto pro próximo campo que
      // realmente precisa de atenção — nome já vem sugerido sozinho, então
      // o que sobra é o preço. Só faz isso na primeira foto: se a pessoa já
      // tá preenchendo o resto e volta pra adicionar mais uma foto depois,
      // puxar o foco de volta seria mais irritante que útil.
      if (isEdit)
        setTimeout(() => {
          priceInputRef.current?.focus();
          priceInputRef.current?.scrollIntoView({ behavior: suave(), block: 'center' });
        }, 350);
    }
  }

  function removeImage(i: number) {
    setTouched(true);
    const img = images[i];
    if (img.url) setRemovedUrls(prev => [...prev, img.url!]);
    setImages(prev => prev.filter((_, idx) => idx !== i));
  }

  function makeCover(i: number) {
    setTouched(true);
    setImages(prev => {
      const next = [...prev];
      const [chosen] = next.splice(i, 1);
      next.unshift(chosen);
      return next;
    });
  }

  const priceValid = !!price && parseBRL(price) > 0;
  const weightKgValid = parseDecimal(weightKg) > 0;

  // O aviso some sozinho assim que o campo fica certo.
  if (fieldError) {
    const ok = {
      fotos: images.length > 0,
      nome: !!name.trim(),
      preco: priceValid,
      peso: weightKgValid,
      cor: rows.length > 0 && !colorUnchosen && !colorPending,
    }[fieldError.field];
    if (ok) setFieldError(null);
  }

  function failField(field: FieldKey, msg: string, elementId: string) {
    setError('');
    setFieldError({ field, msg });
    if (!isEdit) setWizardStep({ fotos: 1, nome: 3, preco: 3, cor: 3, peso: 4 }[field]);
    vibrate([30, 60, 30]);
    // Espera o campo aparecer (o peso fica em "Mais campos") e leva até ele.
    setTimeout(() => {
      const el = document.getElementById(elementId);
      el?.scrollIntoView({ behavior: suave(), block: 'center' });
      (el as HTMLElement | null)?.focus?.({ preventScroll: true });
    }, 60);
  }

  // Só pro aviso na tela; o salvamento confere de novo com o estoque atual.
  const orphanedWithStock = isEdit
    ? variacoesRemovidas(
        initial!.id!,
        existingSkus,
        rows.map(r => variantIdFor(size, r.fabric)),
      ).comEstoque
    : [];

  function goNext() {
    if (wizardStep === 1 && images.length === 0)
      return failField('fotos', 'Tire pelo menos uma foto do produto.', 'prod-fotos');
    if (wizardStep === 3) {
      if (!name.trim()) return failField('nome', 'Escreva o nome do produto.', 'prod-nome');
      if (!priceValid)
        return failField(
          'preco',
          price ? 'Preço inválido. Digite o valor, por exemplo 8990 para R$ 89,90.' : 'Digite o preço de venda.',
          'prod-preco',
        );
      if (colorUnchosen) return failField('cor', 'Escreva o nome da cor.', colorFieldId(rows[0]?.fabric ?? FABRICS[0]));
      if (colorPending) return failField('cor', colorPendingMsg, colorFieldId(rows[0]?.fabric ?? FABRICS[0]));
    }
    setFieldError(null);
    vibrate();
    setWizardStep(s => Math.min(WIZARD_STEPS.length, s + 1));
    window.scrollTo({ top: 0, behavior: suave() });
  }
  function goBack() {
    setFieldError(null);
    setWizardStep(s => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: suave() });
  }

  const [successToast, setSuccessToast] = useState('');
  const pendingNewRef = useRef<DocumentReference | null>(null);
  const pendingCreatedIdRef = useRef('');

  async function handleSubmit(mode: 'list' | 'another' = 'list') {
    // Na mesma ordem da tela, de cima para baixo.
    if (images.length === 0) return failField('fotos', 'Tire pelo menos uma foto do produto.', 'prod-fotos');
    if (!name.trim()) return failField('nome', 'Escreva o nome do produto.', 'prod-nome');
    if (!priceValid)
      return failField(
        'preco',
        price ? 'Preço inválido. Digite só o valor, por exemplo 89,90.' : 'Digite o preço de venda.',
        'prod-preco',
      );
    if (!weightKgValid) {
      setMoreOpen(true);
      return failField('peso', 'Digite o peso de uma peça em kg, por exemplo 1,2.', 'prod-peso');
    }
    if (rows.length === 0 || colorUnchosen)
      return failField(
        'cor',
        rows.length === 0 ? 'Escolha a cor do produto.' : 'Escreva o nome da cor.',
        colorFieldId(rows[0]?.fabric ?? FABRICS[0]),
      );
    if (colorPending) return failField('cor', colorPendingMsg, colorFieldId(rows[0]?.fabric ?? FABRICS[0]));

    // A confirmação vem antes de qualquer upload ou exclusão: cancelar aqui
    // não pode deixar nada pela metade. Com o estoque lido agora, não o
    // carregado ao abrir: aquela leitura pode ter falhado ou estar velha, e
    // aí a variação saía do produto sem confirmação, com o estoque fantasma.
    let skusSalvos = new Set<string>();
    let removidasAgora: string[] = [];
    if (isEdit) {
      const productId = initial!.id!;
      const estoqueAgora: Record<string, EstoqueVariacao> = {};
      try {
        (await getDocs(query(collection(db, 'inventory'), where('productId', '==', productId)))).forEach(d => {
          estoqueAgora[d.id] = { quantity: d.data().quantity ?? 0, reserved: d.data().reserved ?? 0 };
        });
      } catch (e) {
        console.error(e);
        setError(
          navigator.onLine === false
            ? 'Sem internet. O produto continua aqui; tente salvar de novo quando a conexão voltar.'
            : 'Não deu para conferir o estoque. Tente salvar de novo.',
        );
        return;
      }
      skusSalvos = new Set(Object.keys(estoqueAgora));
      const atuais = variacoesRemovidas(
        productId,
        estoqueAgora,
        rows.map(r => variantIdFor(size, r.fabric)),
      );
      // Pedido aguardando pagamento segura essa variação: a regra não deixa
      // apagar o estoque, e tirar a variação do produto escondia esse
      // estoque quando o pedido fosse cancelado.
      if (atuais.reservadas.length > 0) {
        setError(
          atuais.reservadas.length === 1
            ? 'Uma variação que você tirou tem pedido aguardando pagamento. Mantenha a variação até o pedido ser pago ou cancelado.'
            : `${atuais.reservadas.length} variações que você tirou têm pedido aguardando pagamento. Mantenha as variações até os pedidos serem pagos ou cancelados.`,
        );
        return;
      }
      removidasAgora = atuais.removidas;
      if (atuais.comEstoque.length > 0) {
        const count = atuais.comEstoque.length;
        const { confirmed: ok } = await confirmDialog({
          message: `${count === 1 ? 'Uma variação removida ainda tem' : `${count} variações removidas ainda têm`} estoque cadastrado.`,
          detail: 'Se continuar, esse estoque será apagado permanentemente.',
          confirmLabel: 'Continuar mesmo assim',
          variant: 'danger',
        });
        if (!ok) return;
      }
    }

    setSaving(true);
    setError('');
    setFieldError(null);
    try {
      // Fotos removidas só são apagadas DEPOIS que o produto foi salvo.
      // Antes a exclusão começava junto com o upload: se o salvamento
      // falhasse (ou o vendedor cancelasse a confirmação acima), o produto
      // ficava apontando pra fotos que já não existiam.
      const deleteOldPhotos = () =>
        removedUrls.length > 0
          ? Promise.allSettled(
              removedUrls.map(url => {
                try {
                  const m = url.match(/\/o\/(.+?)\?/);
                  if (!m) return Promise.resolve();
                  return deleteObject(ref(storage, decodeURIComponent(m[1])));
                } catch {
                  return Promise.resolve();
                }
              }),
            )
          : Promise.resolve();

      const now = new Date();
      const folder = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
      const uploadNewPhotos = Promise.all(
        images.map(async (img, i) => {
          if (img.url) return img.url;
          if (!img.blob) return null;
          const ext = img.blob.type === 'image/webp' ? 'webp' : img.blob.type === 'image/avif' ? 'avif' : 'jpg';
          const fname = `${Date.now()}_${i}.${ext}`;
          const storageRef = ref(storage, `products/${folder}/${fname}`);
          await uploadBytes(storageRef, img.blob, {
            contentType: img.blob.type || 'image/webp',
            cacheControl: 'public, max-age=31536000, immutable',
            customMetadata: { index: String(i) },
          });
          return getDownloadURL(storageRef);
        }),
      );

      const uploaded = await uploadNewPhotos;
      const uploadedUrls: string[] = uploaded.filter((u): u is string => !!u);

      const priceCents = Math.round(parseBRL(price) * 100);
      const tagArr = tags
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);
      const builtVariants = rows.map(({ fabric, color, colorName }) => ({
        id: variantIdFor(size, fabric),
        size,
        fabric,
        color,
        colorName: finalColorName(colorName),
      }));

      // O preço da loja física vai para o interno (só a equipe lê); o
      // produto é público. Ver lib/productInternal.ts.
      const internalData = { storePrice: priceCents, updatedAt: serverTimestamp() };
      const data = {
        name: formatProductName(name),
        description,
        price: sitePriceCents(priceCents, priceRule),
        weightKg: parseDecimal(weightKg),
        category,
        tags: tagArr,
        images: uploadedUrls,
        active,
        variants: builtVariants,
        updatedAt: serverTimestamp(),
        ...(yarnCount ? { yarnCount } : {}),
        ...(composition ? { composition } : {}),
        ...(weightGsm ? { weightGsm: parseInt(weightGsm) } : {}),
        ...(certifications
          ? {
              certifications: certifications
                .split(',')
                .map(s => s.trim())
                .filter(Boolean),
            }
          : {}),
        ...(category === 'Jogos de cama' ? { fronhaCount } : {}),
      };

      if (isEdit) {
        const productId = initial!.id!;
        // skusSalvos vem da leitura feita antes da confirmação: a lista
        // carregada ao abrir o formulário pode ter falhado, e aí o setDoc
        // abaixo zerava a quantidade de uma variação existente.

        // Grava tudo em paralelo — antes eram writes sequenciais (1 por
        // tecido + 1 por SKU removido, um de cada vez), o que somava
        // segundos numa conexão de celular pra produtos com vários
        // tecidos. Promise.all despacha todas as escritas de uma vez.
        // Produto e preço da loja juntos; sai do produto o storePrice antigo.
        const priceBatch = writeBatch(db);
        priceBatch.update(doc(db, 'products', productId), { ...data, storePrice: deleteField() });
        priceBatch.set(doc(db, productInternalPath(productId)), internalData, { merge: true });
        await Promise.all([
          priceBatch.commit(),
          ...removidasAgora.map(sku =>
            deleteDoc(doc(db, 'inventory', sku)).catch(err => {
              // Reserva que chegou depois da leitura acima: a regra recusa.
              console.warn('[ProductForm] não foi possível apagar o estoque da variação removida', sku, err);
            }),
          ),
          ...rows
            .map(r => ({ variantId: variantIdFor(size, r.fabric), r }))
            .filter(({ variantId }) => !skusSalvos.has(`${productId}_${variantId}`))
            .map(({ variantId, r }) =>
              setDoc(doc(db, 'inventory', `${productId}_${variantId}`), {
                productId,
                sku: `${productId}_${variantId}`,
                variant: {
                  id: variantId,
                  size,
                  fabric: r.fabric,
                  color: r.color,
                  colorName: finalColorName(r.colorName),
                },
                quantity: 0,
                reserved: 0,
                lowStockThreshold: 3,
                history: [],
                updatedAt: serverTimestamp(),
              }),
            ),
          // Cor trocada numa variação que já existe: o estoque guarda o nome
          // também (alerta de estoque baixo), senão ficava o antigo.
          ...rows.flatMap(r => {
            const sku = `${productId}_${variantIdFor(size, r.fabric)}`;
            const current = existingSkus[sku];
            const colorName = finalColorName(r.colorName);
            if (!current || (current.colorName === colorName && current.color === r.color)) return [];
            // Só o rótulo: se a regra recusar (estoque antigo sem algum
            // campo), o produto salva mesmo assim.
            return [
              updateDoc(doc(db, 'inventory', sku), {
                'variant.color': r.color,
                'variant.colorName': colorName,
                updatedAt: serverTimestamp(),
              }).catch(err => console.warn('[ProductForm] não foi possível atualizar a cor no estoque', sku, err)),
            ];
          }),
        ]);
      } else {
        // Mesmo ID em novas tentativas: se o produto foi gravado e o estoque
        // falhou (conexão ruim), salvar de novo completa ESTE produto em vez
        // de criar um duplicado ativo e sem estoque.
        const newRef = pendingNewRef.current ?? doc(collection(db, 'products'));
        pendingNewRef.current = newRef;
        const createBatch = writeBatch(db);
        createBatch.set(newRef, { ...data, createdAt: serverTimestamp() });
        createBatch.set(doc(db, productInternalPath(newRef.id)), internalData, { merge: true });
        await createBatch.commit();
        await Promise.all(
          rows.map(r => {
            const variantId = variantIdFor(size, r.fabric);
            const sku = `${newRef.id}_${variantId}`;
            return setDoc(doc(db, 'inventory', sku), {
              productId: newRef.id,
              sku,
              variant: {
                id: variantId,
                size,
                fabric: r.fabric,
                color: r.color,
                colorName: finalColorName(r.colorName),
              },
              quantity: r.qty,
              reserved: 0,
              lowStockThreshold: 3,
              // Estoque inicial também entra no histórico (antes o número
              // aparecia sem nenhuma movimentação que o explicasse).
              history:
                r.qty > 0
                  ? [
                      {
                        type: 'in',
                        quantity: r.qty,
                        reason: 'Estoque inicial (cadastro do produto)',
                        date: new Date().toISOString(),
                        by: staffActor(user),
                      },
                    ]
                  : [],
              updatedAt: serverTimestamp(),
            });
          }),
        );
      }
      await deleteOldPhotos();
      // A loja mostra o produto atualizado na hora (sem esperar o ISR).
      const savedId = isEdit ? initial!.id! : pendingNewRef.current?.id;
      if (savedId) {
        callApi('/api/painel/revalidate-store', { method: 'POST', body: { productId: savedId } }).catch(() => {
          /* best-effort */
        });
      }
      pendingCreatedIdRef.current = pendingNewRef.current?.id ?? '';
      pendingNewRef.current = null;
      clearDraft();
      if (!isEdit && user) {
        // Grava categoria/tamanho/tecidos como padrão pro próximo cadastro
        // dessa pessoa — mesmo em outro dia/sessão, não só dentro deste
        // lote. Fire-and-forget, não trava o fluxo de salvar por causa
        // disso.
        setStaffPref(user.uid, 'lastCategory', category).catch(() => {});
        setStaffPref(user.uid, 'lastSize', size).catch(() => {});
        setStaffPref(
          user.uid,
          'lastFabrics',
          rows.map(r => r.fabric),
        ).catch(() => {});
      }
      if (mode === 'another' && !isEdit) {
        vibrate([12, 40, 12]);
        setSuccessToast(`"${data.name}" criado!`);
        setTimeout(() => setSuccessToast(''), 3000);
        startAnother();
      } else if (!isEdit) {
        vibrate([12, 40, 12]);
        setCreated({ id: pendingCreatedIdRef.current, name: data.name, active });
        window.scrollTo({ top: 0 });
      } else {
        vibrate();
        setTouched(false);
        router.push('/painel/produtos');
      }
    } catch (e) {
      console.error(e);
      setError(
        navigator.onLine === false
          ? 'Sem internet. O produto continua aqui; tente salvar de novo quando a conexão voltar.'
          : 'Não deu para salvar. Tente de novo; nada do que você preencheu foi perdido.',
      );
    } finally {
      setSaving(false);
    }
  }

  // Cadastro em lote: mantém tipo, tamanho, peso e especificações (o que se
  // repete entre produtos parecidos), limpa o que é deste item: nome, fotos,
  // preço, cor e quantidade. Volta para a primeira etapa.
  function startAnother() {
    setName('');
    setNameEditedManually(false);
    setDescription('');
    setPrice('');
    setImages([]);
    setRemovedUrls([]);
    const resetRows = rows.map(r => ({ fabric: r.fabric, color: '#E8DCC8', colorName: '', qty: 1 }));
    setRows(resetRows);
    rowMemory.current = new Map(resetRows.map(r => [r.fabric, r]));
    setTags('');
    setCreated(null);
    setWizardStep(1);
    window.scrollTo({ top: 0, behavior: suave() });
  }

  // Atalho Ctrl/Cmd+Enter salva de qualquer lugar da tela — evita ter que
  // rolar até o fim depois de preencher tudo.
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;
  const canSubmitRef = useRef(true);
  canSubmitRef.current = !saving;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmitRef.current) {
        e.preventDefault();
        handleSubmitRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Blocos do formulário, montados uma vez e usados na edição (página
  // única) e no passo a passo do produto novo.
  const photosBlock = (
    <>
      {/* Celular: três por linha, com "Usar de capa" em letra de ler
                embaixo da foto (em cima dela, em 10px, não dava para ler nem
                acertar). Computador: miniaturas pequenas lado a lado. */}
      <div className={images.length === 0 ? '' : 'grid grid-cols-3 gap-x-2 gap-y-3 sm:flex sm:flex-wrap sm:gap-2'}>
        {images.map((img, i) => (
          <div key={i} className="group relative flex flex-col gap-1 sm:w-20">
            <img
              src={img.dataUrl}
              alt=""
              className="border border-mist aspect-square w-full rounded-xl object-cover sm:h-20"
            />
            {i === 0 ? (
              <span className="flex min-h-11 items-center justify-center text-[13px] font-semibold text-ink sm:min-h-0 sm:text-[12px]">
                Capa
              </span>
            ) : (
              <button
                type="button"
                onClick={() => makeCover(i)}
                aria-label={`Usar de capa (foto ${i + 1})`}
                className="min-h-11 rounded-lg px-1 text-[15px] leading-tight font-semibold text-clay transition-colors hover:bg-clay/10 hover:text-clay-d sm:min-h-0 sm:py-1 sm:text-[12px]"
                title="Usar esta foto de capa"
              >
                Usar de capa
              </button>
            )}
            {/* Dentro do canto da foto, discreto; vira vermelho só no
                      hover/toque. Antes era um círculo vermelho grande vazando
                      pra fora da miniatura e cobrindo a vizinha. */}
            <button
              type="button"
              onClick={() => removeImage(i)}
              className="group/rm absolute top-0 right-0 flex h-10 w-10 items-center justify-center"
              aria-label={`Remover a foto ${i + 1}`}
            >
              {/* Círculo de 28px, área de toque de 40px. */}
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-[background-color,transform] duration-150 group-hover/rm:bg-red-600 group-active/rm:scale-90">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </span>
            </button>
          </div>
        ))}

        <button
          id="prod-fotos"
          type="button"
          onClick={() => setShowCamera(true)}
          className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-clay/40 text-clay-d transition-colors hover:border-clay dark:text-clay ${images.length === 0 ? 'h-32 w-full bg-clay/[0.04]' : 'aspect-square w-full sm:h-20 sm:w-20'}`}
        >
          <svg
            aria-hidden="true"
            width={images.length === 0 ? 30 : 22}
            height={images.length === 0 ? 30 : 22}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          <span
            className={
              images.length === 0
                ? 'text-[15px] font-semibold'
                : 'text-[15px] font-semibold sm:text-[12px] sm:font-medium'
            }
          >
            {images.length > 0 ? 'Mais fotos' : 'Tirar ou escolher foto'}
          </span>
        </button>
      </div>
      {fieldErr('fotos')}
    </>
  );
  const typeBlock = (
    <>
      <div>
        <label id="prod-categoria-label" className="label">
          Tipo de produto
        </label>
        <div role="group" aria-labelledby="prod-categoria-label" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CATEGORIES.map(c => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => {
                vibrate();
                setCategory(c);
              }}
              className={`border min-h-[52px] rounded-xl px-3 text-[15px] font-semibold transition-colors sm:text-[14px] ${
                category === c
                  ? 'border-ink bg-ink text-paper'
                  : 'border-mist bg-paper text-mid hover:border-clay/50 hover:text-clay'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label id="prod-tamanho-label" className="label">
          Tamanho
        </label>
        <div role="group" aria-labelledby="prod-tamanho-label" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SIZES.map(s => (
            <button
              key={s}
              type="button"
              aria-pressed={size === s}
              onClick={() => {
                vibrate();
                setSize(s);
              }}
              className={`border min-h-[52px] rounded-xl text-[15px] font-semibold transition-colors sm:text-[14px] ${
                size === s
                  ? 'border-ink bg-ink text-paper'
                  : 'border-mist bg-paper text-mid hover:border-clay/50 hover:text-clay'
              }`}
            >
              {SIZE_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {category === 'Jogos de cama' &&
        (fronhaOpen ? (
          <div>
            <label id="prod-fronhas-label" className="label">
              Quantas fronhas vêm no jogo?
            </label>
            <Stepper labelledBy="prod-fronhas-label" value={fronhaCount} min={1} max={10} onChange={setFronhaCount} />
            <p className="mt-1.5 text-[13px] text-faint sm:text-[11.5px]">
              Padrão: berço e solteiro com 1, casal, queen e king com 2.
              {fronhaOverride !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setFronhaOverride(null);
                    setFronhaOpen(false);
                  }}
                  className="mt-1 block min-h-11 text-[15px] font-semibold text-clay underline underline-offset-2 sm:mt-0 sm:ml-1 sm:inline sm:min-h-0 sm:text-[11.5px]"
                >
                  Voltar ao padrão
                </button>
              )}
            </p>
          </div>
        ) : (
          <p className="text-[15px] text-mid sm:text-[13px]">
            Vem com{' '}
            <strong className="text-ink">
              {fronhaCount} {fronhaCount === 1 ? 'fronha' : 'fronhas'}
            </strong>
            .{' '}
            <button
              type="button"
              onClick={() => setFronhaOpen(true)}
              className="font-semibold text-clay underline underline-offset-2"
            >
              Mudar
            </button>
          </p>
        ))}
    </>
  );
  const nameBlock = (
    <>
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <label htmlFor="prod-nome" className="label mb-0">
            Nome do produto
          </label>
          {nameEditedManually && currentNameSuggestion && name !== currentNameSuggestion && (
            <button
              type="button"
              onClick={() => {
                setName(currentNameSuggestion);
                setNameEditedManually(false);
              }}
              className="-my-2 flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-clay transition-colors hover:text-ink sm:min-h-9 sm:gap-1 sm:text-[11px] sm:font-medium"
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                <path d="M3 21v-5h5" />
              </svg>
              Usar sugestão automática
            </button>
          )}
        </div>
        <div className="relative">
          <input
            id="prod-nome"
            value={name}
            onChange={e => {
              setName(e.target.value);
              setNameEditedManually(true);
            }}
            placeholder="Ex.: Lençol Casal Malha Branco"
            autoComplete="off"
            enterKeyHint="next"
            aria-invalid={fieldError?.field === 'nome'}
            className={`input ${justAutoUpdated ? 'border-clay/40 bg-clay/[0.06]' : ''} ${fieldError?.field === 'nome' ? 'border-red-400' : ''}`}
          />
        </div>
        {!nameEditedManually && name && (
          <p className="mt-1 text-[13px] text-faint sm:text-[12.5px]" aria-live="polite">
            Preenchido sozinho com o tipo e o tamanho. Pode mudar se quiser.
          </p>
        )}
        {fieldErr('nome')}
      </div>
    </>
  );
  const priceBlock = (
    <>
      <div>
        <label htmlFor="prod-preco" className="label">
          {priceRule.pct > 0 || (priceRule.feeCents ?? 0) > 0 ? 'Preço na loja' : 'Preço de venda'}
        </label>
        <div className="relative max-w-[14rem]">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[17px] text-mid">R$</span>
          <input
            id="prod-preco"
            ref={priceInputRef}
            value={price}
            onChange={e => setPrice(maskBRL(e.target.value))}
            placeholder="0,00"
            inputMode="numeric"
            aria-invalid={fieldError?.field === 'preco' || (!!price && !priceValid)}
            className={`input pl-12 text-[18px] ${(price && !priceValid) || fieldError?.field === 'preco' ? 'border-red-400' : ''}`}
          />
        </div>
        {!price && priceSuggestion === null && fieldError?.field !== 'preco' && (
          <p className="mt-1 text-[13px] text-faint sm:text-[12.5px]">
            Só os números, sem vírgula: 8990 vira R$ 89,90.
          </p>
        )}
        {price && !priceValid && fieldError?.field !== 'preco' && (
          <p className="mt-1 text-[15px] text-red-600 sm:text-[11.5px]">
            Digite o valor, por exemplo 8990 para R$ 89,90.
          </p>
        )}
        {fieldErr('preco')}
        {(priceRule.pct > 0 || (priceRule.feeCents ?? 0) > 0) && priceValid && (
          <p className="mt-2 text-[15px] text-mid sm:text-[12.5px]">
            O cliente paga{' '}
            <strong className="font-semibold text-ink">
              {formatCurrency(sitePriceCents(Math.round(parseBRL(price) * 100), priceRule))}
            </strong>{' '}
            no site.
            <span className="mt-0.5 block text-[13px] text-faint sm:mt-0 sm:text-[11.5px]">
              Já soma{priceRule.pct > 0 ? ` ${String(priceRule.pct).replace('.', ',')}%` : ''}
              {priceRule.pct > 0 && (priceRule.feeCents ?? 0) > 0 ? ' e' : ''}
              {(priceRule.feeCents ?? 0) > 0 ? ` ${formatCurrency(priceRule.feeCents ?? 0)} da taxa do PIX` : ''}. Dá
              para mudar em Configurações.
            </span>
          </p>
        )}
        {priceSuggestion !== null && !price && (
          <button
            type="button"
            onClick={() => setPrice(maskBRL(String(priceSuggestion)))}
            className="border mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full border-clay/30 bg-clay/5 px-3.5 py-1.5 text-[15px] font-semibold text-clay transition-[background-color,transform] duration-150 hover:bg-clay/10 active:scale-[0.97] sm:text-[12px]"
          >
            Usar {formatCurrency(priceSuggestion)}
            <span className="font-normal text-faint">· média dos parecidos</span>
          </button>
        )}
      </div>
    </>
  );
  const moreBlock = (
    <>
      {/* Como o "Mais campos" do catálogo do WhatsApp: à vista só o que
                todo produto precisa (foto, nome, preço, tamanho, cor). O peso
                já vem do tamanho; descrição e tags são opcionais. */}
      <button
        type="button"
        onClick={() => setMoreOpen(o => !o)}
        aria-expanded={moreOpen}
        className="flex min-h-11 items-center gap-1.5 self-start text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[12.5px]"
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`transition-transform duration-200 ease-out ${moreOpen ? 'rotate-90' : ''}`}
        >
          <path d="M9 18l6-6-6-6" />
        </svg>
        <span className="text-left">
          {moreOpen ? 'Menos campos' : 'Mais campos'}
          {!moreOpen && (
            <span className="block text-[13px] font-normal text-faint sm:text-[11.5px]">
              Descrição, peso e palavras de busca
            </span>
          )}
        </span>
      </button>

      {moreOpen && (
        <div className="flex flex-col gap-4 motion-safe:animate-fade-down">
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3">
              <label htmlFor="prod-descricao" className="label mb-0">
                Descrição <span className="font-normal text-faint normal-case">(opcional)</span>
              </label>
              {!description.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    setDescription(
                      suggestProductDescription({
                        category: category as (typeof CATEGORIES)[number],
                        size,
                        fronhaCount: category === 'Jogos de cama' ? fronhaCount : undefined,
                        colorName: rows[0]?.colorName,
                      }),
                    )
                  }
                  className="text-[15px] font-semibold whitespace-nowrap text-clay hover:text-clay-d sm:text-[12px]"
                >
                  Escrever para mim
                </button>
              )}
            </div>
            <textarea
              id="prod-descricao"
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={3}
              placeholder="Material, medidas, cuidados com lavagem..."
              className="input resize-none"
            />
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3">
              <label htmlFor="prod-peso" className="label mb-0">
                Peso de uma peça (kg) <span className="text-red-700">*</span>
              </label>
              <button
                type="button"
                onClick={() => setWeightsModalOpen(true)}
                // Era um texto de 10px sem área de toque; agora 44px de altura sem mexer na linha.
                className="-my-3 -mr-2 inline-flex min-h-11 items-center px-2 text-[15px] font-semibold whitespace-nowrap text-clay hover:text-clay-d sm:text-[12px]"
              >
                Editar padrões
              </button>
            </div>
            <div className="relative max-w-[10rem]">
              <input
                id="prod-peso"
                type="text"
                value={weightKg}
                onChange={e => {
                  setWeightKg(e.target.value);
                  setWeightEditedManually(true);
                  setWeightTypedByHand(true);
                }}
                placeholder="Ex.: 1,2"
                inputMode="decimal"
                className={`input ${(weightKg && !weightKgValid) || fieldError?.field === 'peso' ? 'border-red-400' : ''} ${justAutoUpdatedWeight ? 'border-clay/40 bg-clay/[0.06]' : ''}`}
              />
            </div>
            {!weightEditedManually && weightKg && (
              <p className="mt-1 text-[13px] text-faint sm:text-[12.5px]">
                Já vem com o peso padrão desse tamanho. Usado para calcular o frete.
              </p>
            )}
            {fieldErr('peso')}
          </div>

          <div>
            <label htmlFor="prod-tags" className="label">
              Palavras para a busca{' '}
              <span className="font-normal text-faint normal-case">(opcional, separe com vírgula)</span>
            </label>
            <input
              id="prod-tags"
              value={tags}
              onChange={e => setTags(e.target.value)}
              placeholder="Ex.: presente, verão"
              autoComplete="off"
              autoCapitalize="none"
              className="input"
            />
          </div>
        </div>
      )}
    </>
  );
  const colorBlock = (
    <>
      <div className="flex flex-col gap-2.5">
        {rows.map(r => (
          <div key={r.fabric} className="border border-mist flex flex-col gap-3 rounded-xl bg-warm/40 p-3.5">
            {rows.length > 1 && (
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold text-ink sm:text-[13px]">{r.fabric}</span>
                <button
                  type="button"
                  onClick={() => toggleFabric(r.fabric)}
                  className="-my-1 -mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-red-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  aria-label={`Remover ${r.fabric}`}
                >
                  <svg
                    aria-hidden="true"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
              <div>
                <label htmlFor={colorFieldId(r.fabric)} className="label">
                  Nome da cor
                </label>
                <ColorNameField
                  id={colorFieldId(r.fabric)}
                  value={r.color}
                  colorName={r.colorName}
                  check={colorChecks[rows.indexOf(r)] ?? { state: 'ok' }}
                  storeColors={sortBySimilarity(r.colorName, storeColors ?? [])}
                  invalid={fieldError?.field === 'cor'}
                  onChange={(hex, colorName) => updateRow(r.fabric, { color: hex, colorName })}
                  onKeepTypo={() => setKeptTypos(cur => new Set(cur).add(colorKey(r.colorName)))}
                  onConfirmNew={() => setConfirmedNew(cur => new Set(cur).add(colorKey(r.colorName)))}
                  onBlur={() => {
                    if (r.colorName.trim()) updateRow(r.fabric, { colorName: finalColorName(r.colorName) });
                  }}
                />
                {fieldErr('cor')}
              </div>

              {!isEdit && (
                <div>
                  <label htmlFor={`prod-estoque-${r.fabric}`} className="label">
                    Quantas peças você tem
                  </label>
                  <Stepper
                    id={`prod-estoque-${r.fabric}`}
                    value={r.qty}
                    min={0}
                    max={9999}
                    onChange={n => updateRow(r.fabric, { qty: n })}
                  />
                </div>
              )}
            </div>
            {isEdit && (
              <p className="text-[15px] text-faint sm:text-[12px]">
                A quantidade muda na tela{' '}
                <Link href="/painel/estoque" className="font-semibold text-clay underline underline-offset-2">
                  Estoque
                </Link>
                .
              </p>
            )}
          </div>
        ))}
      </div>
    </>
  );
  const visibilityBlock = (
    <>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox checked={active} onChange={e => setActive(e.target.checked)} />
        <span className="text-[15px] text-mid sm:text-sm">
          {isEdit ? 'Mostrar na loja' : 'Mostrar na loja assim que salvar'}{' '}
          <span className="block text-[13px] text-faint sm:text-[11.5px]">
            {isEdit ? 'Desmarque para esconder sem apagar.' : 'Desmarque se ainda for terminar depois.'}
          </span>
        </span>
      </label>
    </>
  );

  if (created) {
    const storeUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/produtos/${created.id}`;
    const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${created.name}\n${storeUrl}`)}`;
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-4 pt-6 pb-24 text-center sm:px-0">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-clay/10 text-clay motion-safe:animate-scale-in">
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M20 6L9 17l-5-5" />
          </svg>
        </div>
        <div>
          <h2 className="font-display text-2xl text-ink">{created.active ? 'Produto publicado!' : 'Produto salvo!'}</h2>
          <p className="mt-1.5 text-[15px] text-mid sm:text-[13.5px]">
            {created.active ? (
              <>&ldquo;{created.name}&rdquo; já aparece na loja.</>
            ) : (
              <>&ldquo;{created.name}&rdquo; ficou escondido. Para mostrar na loja, abra o produto em Produtos.</>
            )}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2.5">
          <button onClick={startAnother} className="btn-primary w-full py-3.5 text-[15px]">
            Cadastrar outro parecido
          </button>
          {created.active && (
            <>
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-mist w-full rounded-xl py-3.5 text-[15px] font-medium text-ink transition-colors hover:bg-warm"
              >
                Mandar no WhatsApp
              </a>
              <a
                href={`/produtos/${created.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-mist w-full rounded-xl py-3.5 text-[15px] font-medium text-ink transition-colors hover:bg-warm"
              >
                Ver na loja
              </a>
            </>
          )}
          <button
            onClick={() => router.push('/painel/produtos')}
            className="w-full py-3 text-[15px] font-medium text-mid hover:text-ink sm:text-[14px]"
          >
            Voltar para Produtos
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {showCamera && <PhotoCaptureModal onDone={handlePhotosCaptured} onClose={() => setShowCamera(false)} />}
      {weightsModalOpen && (
        <DefaultWeightsModal
          current={defaultWeightsBySize}
          onClose={() => setWeightsModalOpen(false)}
          onSaved={next => {
            setDefaultWeightsBySize(next);
            if (!weightEditedManually) {
              const updated = next[size as keyof typeof next];
              if (updated) setWeightKg(String(updated));
            }
          }}
        />
      )}
      {duplicateModalOpen && (
        <DuplicateProductModal onPick={applyDuplicateSource} onClose={() => setDuplicateModalOpen(false)} />
      )}

      <div className="mx-auto max-w-xl px-0 pb-40" onInput={markTouched} onChange={markTouched}>
        {/* ── Progresso do passo a passo ── */}
        {!isEdit && (
          <div className="mb-5">
            <div className="mb-2 flex items-center justify-between">
              <p aria-live="polite" className="text-[13px] font-semibold text-mid sm:text-[12px]">
                Passo {wizardStep} de {WIZARD_STEPS.length}
                <span className="sr-only">: {WIZARD_STEPS[wizardStep - 1]}</span>
              </p>
              <p className="text-[13px] text-faint sm:text-[12px]">{WIZARD_STEPS[wizardStep - 1]}</p>
            </div>
            <div className="flex gap-1.5" aria-hidden="true">
              {WIZARD_STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i < wizardStep ? 'bg-clay' : 'bg-mist'}`}
                />
              ))}
            </div>
          </div>
        )}

        {!isEdit && wizardStep === 1 && pendingDraft && !draftBannerDismissed && (
          <div className="border mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[4px] border-clay/30 bg-clay/5 px-4 py-3">
            <p className="text-[15px] text-ink sm:text-[12px]">
              Encontramos um rascunho não finalizado{pendingDraft.name ? ` de "${pendingDraft.name}"` : ''}.
            </p>
            <div className="flex shrink-0 gap-2">
              <button
                onClick={restoreDraft}
                className="min-h-11 rounded-lg px-2 text-[15px] font-semibold text-clay hover:bg-clay/10 hover:text-clay-d sm:text-[12px]"
              >
                Continuar rascunho
              </button>
              <button
                onClick={discardDraft}
                className="min-h-11 rounded-lg px-2 text-[15px] font-semibold text-mid hover:bg-warm hover:text-ink sm:text-[12px] sm:text-faint sm:hover:text-mid"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {!isEdit && wizardStep === 1 && (
          <button
            type="button"
            onClick={() => setDuplicateModalOpen(true)}
            className="border border-mist mb-5 flex w-full items-center justify-center gap-2 rounded-xl border-dashed px-4 py-2.5 text-[15px] font-semibold text-mid transition-colors hover:border-clay/50 hover:bg-clay/5 hover:text-clay sm:text-[12px]"
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
            </svg>
            Começar a partir de um produto parecido
          </button>
        )}

        {hasMixedLegacySizes && (
          <div className="border mb-5 rounded-[4px] border-amber-300 bg-amber-50 px-4 py-3">
            <p className="text-[15px] leading-relaxed text-amber-800 sm:text-[12px]">
              Este produto tem variações com tamanhos diferentes cadastradas de um jeito antigo. Ao salvar, todas as
              variações passam a usar o tamanho escolhido abaixo.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="border mb-5 flex items-center gap-2 rounded-[4px] border-red-200 bg-red-50 px-4 py-3 text-[15px] text-red-600 sm:text-sm"
          >
            <IconAlert size={15} className="shrink-0" />
            {error}
          </div>
        )}

        {isEdit ? (
          <div className="flex flex-col gap-8">
            <FormSection step={1} title="Fotos do produto" hint="A primeira foto é a capa da loja.">
              {photosBlock}
            </FormSection>

            <FormSection step={2} title="Que produto é esse?">
              {typeBlock}
              {nameBlock}
              {priceBlock}
              {moreBlock}
            </FormSection>

            <FormSection step={3} title="Cor e estoque" hint={FABRIC_LABEL}>
              {colorBlock}
            </FormSection>

            <FormSection step={4} title="Aparecer na loja">
              {visibilityBlock}
            </FormSection>

            {/* ── Aviso: variações removidas que ainda têm estoque ── */}
            {isEdit && orphanedWithStock.length > 0 && (
              <div className="border -mt-2 flex items-start gap-2.5 rounded-[4px] border-amber-300 bg-amber-50 px-4 py-3">
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="mt-0.5 shrink-0 text-amber-600"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <p className="text-[15px] leading-relaxed text-amber-800 sm:text-[12px]">
                  {orphanedWithStock.length === 1
                    ? 'Uma variação removida ainda tem estoque cadastrado.'
                    : `${orphanedWithStock.length} variações removidas ainda têm estoque cadastrado.`}{' '}
                  Ao salvar, esse estoque será apagado.
                </p>
              </div>
            )}
          </div>
        ) : (
          // Cada etapa entra num esmaecer curto (antes trocava de estalo e parecia
          // que a tela só piscou); key reinicia a animação a cada passo.
          <div
            key={wizardStep}
            className="flex flex-col gap-5 motion-safe:animate-fade-in motion-safe:[animation-duration:180ms]"
          >
            {wizardStep === 1 && (
              <FormSection step={1} title="Fotos do produto" hint="A primeira foto é a capa da loja.">
                {photosBlock}
              </FormSection>
            )}
            {wizardStep === 2 && (
              <FormSection step={2} title="Que produto é esse?">
                {typeBlock}
              </FormSection>
            )}
            {wizardStep === 3 && (
              <FormSection step={3} title="Nome, preço e cor">
                {nameBlock}
                {priceBlock}
                <div>{colorBlock}</div>
              </FormSection>
            )}
            {wizardStep === 4 && (
              <FormSection step={4} title="Confira antes de publicar">
                {/* ── Prévia ao vivo — pra quem não é técnico, ver como vai
                aparecer pro cliente é mais confiável que confiar nos
                campos abstratos do formulário. Atualiza junto com o
                preenchimento, sem precisar publicar pra conferir. ── */}
                {(images[0] || name || price) && (
                  <div>
                    <p className="mb-2 text-[15px] font-semibold text-mid sm:text-[13px]">
                      É assim que vai aparecer na loja
                    </p>
                    <div className="border border-mist bg-paper w-48 overflow-hidden rounded-xl shadow-sm sm:w-40">
                      <div className="relative aspect-[3/4] bg-warm">
                        {images[0] ? (
                          <img src={images[0].dataUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <BrandLogo alt="" className="h-auto w-14 opacity-[0.12]" />
                          </div>
                        )}
                      </div>
                      <div className="px-2.5 pt-2.5 pb-3">
                        <p className="mb-1.5 line-clamp-2 min-h-[2.4em] text-[13px] leading-snug font-medium text-ink sm:text-[10.5px]">
                          {name || 'Nome do produto'}
                        </p>
                        <p className="font-display text-[1.125rem] leading-none font-normal tracking-[-0.01em] text-ink sm:text-[0.95rem]">
                          {priceValid ? formatCurrency(Math.round(parseBRL(price) * 100)) : 'R$ —'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {moreBlock}
                {visibilityBlock}
              </FormSection>
            )}
          </div>
        )}
      </div>

      {/* Toast de sucesso — só aparece no fluxo "cadastrar outro", já que
          não há navegação de página que sirva de confirmação nesse caso */}
      {successToast && (
        <div role="status" className="fixed top-[calc(env(safe-area-inset-top)+1rem)] left-1/2 z-50 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-[15px] font-medium text-paper shadow-lg motion-safe:animate-fade-down sm:text-[13px]">
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <path d="M20 6L9 17l-5-5" />
            </svg>
            {successToast}
          </div>
        </div>
      )}

      {/* Barra de ação fixa — sempre visível, sem precisar rolar até o fim.
          No mobile ela fica ACIMA da barra de navegação inferior do painel
          via .above-panel-tabbar (ver globals.css), senão as duas disputam
          o bottom:0 e ficam sobrepostas. */}
      <div className="above-panel-tabbar border-mist fixed right-0 left-0 z-40 rounded-t-2xl border-t bg-paper/95 shadow-modal backdrop-blur-sm lg:left-64 lg:rounded-none lg:pb-[env(safe-area-inset-bottom)] lg:shadow-none">
        <div className="mx-auto flex max-w-xl flex-col gap-2 px-4 py-3">
          {(fieldError || error) && (
            <p role="status" className="text-center text-[15px] leading-snug font-medium text-red-600 sm:text-[12.5px]">
              {fieldError?.msg ?? error}
            </p>
          )}
          {isEdit ? (
            <div className="flex items-center gap-3">
              <button
                onClick={() => handleSubmit('list')}
                disabled={saving}
                className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
              >
                {saving ? (
                  <>
                    <span className="spinner" />
                    Salvando…
                  </>
                ) : (
                  'Salvar alterações'
                )}
              </button>
              <button
                onClick={() => router.push('/painel/produtos')}
                className="border border-mist shrink-0 rounded-xl px-4 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3 sm:text-sm"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              {wizardStep > 1 ? (
                <button
                  onClick={goBack}
                  disabled={saving}
                  className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
                >
                  Voltar
                </button>
              ) : (
                <button
                  onClick={() => router.push('/painel/produtos')}
                  className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
                >
                  Cancelar
                </button>
              )}
              {wizardStep < WIZARD_STEPS.length ? (
                <button onClick={goNext} className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3">
                  Continuar
                </button>
              ) : (
                <button
                  onClick={() => handleSubmit('list')}
                  disabled={saving}
                  className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
                >
                  {saving ? (
                    <>
                      <span className="spinner" />
                      Salvando…
                    </>
                  ) : active ? (
                    'Publicar na loja'
                  ) : (
                    'Salvar escondido'
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// Peso aceita vírgula ou ponto como decimal ("0,6" ou "0.6"), nunca milhar.
function parseDecimal(s: string): number {
  const t = s.trim();
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/webp';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
