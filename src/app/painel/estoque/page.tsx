'use client';
import {
  collection,
  doc,
  updateDoc,
  getDocs,
  query,
  where,
  increment,
  arrayUnion,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import Link from 'next/link';
import { useId, useMemo, useState, useRef } from 'react';

import { DicaAtalho, useBuscaAtalho } from '@/components/painel/BuscaAtalho';
import { MapaEstoque } from '@/components/painel/estoque/MapaEstoque';
import { InventoryAuditPanel } from '@/components/painel/InventoryAuditPanel';
import { NovaVendaSheet } from '@/components/painel/NovaVendaSheet';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { useAuth } from '@/components/providers/AuthContext';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import {
  IconAlert,
  IconBox,
  IconCheck,
  IconMinusCircle,
  IconPlusCircle,
  IconListCheck,
  IconEdit,
  IconImage,
  IconClock,
  IconX,
  IconCamera,
  IconPrint,
} from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { SegmentPill } from '@/components/ui/SegmentPill';
import { SwapText } from '@/components/ui/SwapText';
import { Toast } from '@/components/ui/Toast';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { db } from '@/lib/firebase/db';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { avisarEstoque } from '@/lib/inventory/avisarEstoque';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { ORDER_STOCK_SOURCE_LABEL, type OrderStockSource } from '@/lib/inventory/stockHistory';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';
import { plural } from '@/lib/shared/plural';
import { foldText } from '@/lib/shared/text';
import { staffActor } from '@/lib/staff/staffActor';
import { formatDate } from '@/lib/utils/format';

interface MovementLog {
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string;
  date: string;
  by?: string;
  saleId?: string;
  source?: OrderStockSource;
}
interface InventoryItem {
  id: string;
  productId: string;
  productName?: string;
  productImage?: string;
  productCategory?: string;
  sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
  reserved: number;
  lowStockThreshold: number;
  history?: MovementLog[];
}

// Tela principal escolhida da última vez: o estoque por tamanho (padrão) ou
// as fotos de vender e registrar chegada, como era antes.
const VISAO_KEY = 'painel-estoque-visao';
type Principal = 'mapa' | 'grade';
const lerVisao = (): Principal => (readLocal(VISAO_KEY) === 'grade' ? 'grade' : 'mapa');

function timeAgo(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 7) return `há ${d} dias`;
  return formatDate(iso);
}

export default function EstoquePage() {
  const { user } = useAuth();
  const { items, loading, loadError } = useInventoryItems<InventoryItem>('estoque');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useBuscaAtalho(searchRef);
  const [mode, setMode] = useState<'dia' | 'contagem'>('dia');
  const visaoSalva = useClientValue(lerVisao, 'mapa');
  const [visaoEscolhida, setVisaoEscolhida] = useState<Principal | null>(null);
  const principal = visaoEscolhida ?? visaoSalva;
  const [emLista, setEmLista] = useState(false);
  const subview: Principal | 'lista' = emLista ? 'lista' : principal;
  function setSubview(v: Principal | 'lista') {
    if (v === 'lista') {
      setEmLista(true);
      return;
    }
    setEmLista(false);
    setVisaoEscolhida(v);
    writeLocal(VISAO_KEY, v);
  }

  // Modo dia-a-dia: qual item tem um formulário de ação aberto
  const [actionFor, setActionFor] = useState<{ id: string; kind: 'venda' | 'entrada' | 'correcao' } | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState<Record<string, number>>({});
  const [onlyLow, setOnlyLow] = useState(false);

  // Modo contagem geral
  const [countDraft, setCountDraft] = useState<Record<string, number>>({});
  const [savingCount, setSavingCount] = useState(false);

  const [toast, setToast] = useState<{ msg: string; onUndo?: () => void } | null>(null);

  function showToast(msg: string, onUndo?: () => void) {
    // Um objeto novo por aviso: duas vendas seguidas têm o mesmo texto e,
    // comparando só o texto, a contagem da primeira fechava a segunda.
    setToast({ msg, onUndo });
  }

  const available = (item: InventoryItem) => item.quantity - item.reserved;
  const isLow = (item: InventoryItem) => available(item) <= item.lowStockThreshold;
  const filtered = items
    .filter(i => {
      if (!search) return true;
      const q = foldText(search);
      return (
        foldText(i.productName || '').includes(q) ||
        foldText(variantLabel(i.variant)).includes(q) ||
        foldText(i.sku || '').includes(q)
      );
    })
    .filter(i => !onlyLow || isLow(i));
  const lowCount = items.filter(isLow).length;
  const lowItems = items.filter(isLow);
  const lowProductNames = Array.from(new Set(lowItems.map(i => i.productName || i.productId)));
  const lowNames =
    lowProductNames.slice(0, 2).join(', ') +
    (lowProductNames.length > 2 ? ` e mais ${lowProductNames.length - 2}` : '');

  // Agrupa por produto (uma linha de várias variações fica muito mais fácil de escanear assim)
  const groups = useMemo(() => {
    const map = new Map<string, InventoryItem[]>();
    for (const item of filtered) {
      const key = item.productId || item.productName || item.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries())
      .map(([productId, list]) => ({ productId, productName: list[0]?.productName || productId, list }))
      .sort((a, b) => a.productName.localeCompare(b.productName));
  }, [filtered]);

  function baseLog(type: 'in' | 'out', quantity: number, reason: string): MovementLog {
    return {
      type,
      quantity,
      reason: reason.trim() || (type === 'out' ? 'Venda presencial (loja física)' : 'Reposição de estoque'),
      date: new Date().toISOString(),
      by: staffActor(user),
    };
  }

  /** Reverte uma movimentação específica já conhecida (nunca "a última do item"
   *  buscada de novo depois -- isso evitaria desfazer a coisa errada se o
   *  histórico já tiver mudado). Nunca apaga/edita o histórico original,
   *  só lança o inverso, então a trilha de auditoria continua íntegra. */
  async function reverseMovement(item: InventoryItem, log: MovementLog) {
    const reversedType = log.type === 'out' ? 'in' : 'out';
    try {
      await updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(reversedType === 'out' ? -log.quantity : log.quantity),
        history: arrayUnion(baseLog(reversedType, log.quantity, `Desfeito: ${log.reason}`)),
        updatedAt: serverTimestamp(),
      });
      avisarEstoque([item.productId]);
      showToast('Desfeito.');
    } catch (err) {
      console.error('[estoque] falha ao desfazer', err);
      showToast('Não deu pra desfazer, tenta de novo.');
    }
  }

  async function applyMovement(item: InventoryItem, type: 'in' | 'out', qty: number, reason: string) {
    if (!Number.isFinite(qty) || qty <= 0) return;
    if (type === 'out') {
      const avail = available(item);
      if (qty > avail) {
        const { confirmed } = await confirmDialog({
          message: `Só tem ${avail} disponível pra venda`,
          detail: `Você está registrando ${qty}. O estoque vai ficar negativo. Continuar mesmo assim?`,
          confirmLabel: 'Continuar',
          variant: 'danger',
        });
        if (!confirmed) return;
      }
    }
    setSubmittingId(item.id);
    const log = baseLog(type, qty, reason);
    try {
      await updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(type === 'out' ? -qty : qty),
        history: arrayUnion(log),
        updatedAt: serverTimestamp(),
      });
      avisarEstoque([item.productId]);
      setActionFor(null);
      // Diz o que foi salvo e como ficou, em vez de só "Venda registrada".
      const ficou = available(item) + (type === 'out' ? -qty : qty);
      showToast(
        `${type === 'out' ? 'Venda' : 'Chegada'} de ${qty} salva. Agora: ${plural(ficou, 'peça', 'peças')} para vender.`,
        () => reverseMovement(item, log),
      );
    } catch (err) {
      console.error('[estoque] falha ao registrar movimentação', err);
      showToast('Não deu pra salvar, tenta de novo.');
    } finally {
      setSubmittingId(null);
    }
  }

  async function applyCorrection(item: InventoryItem, newQty: number, reason: string) {
    if (!Number.isFinite(newQty) || newQty < 0) return;
    const diff = newQty - item.quantity;
    if (diff === 0) {
      setActionFor(null);
      return;
    }
    setSubmittingId(item.id);
    const log = baseLog(diff > 0 ? 'in' : 'out', Math.abs(diff), reason || 'Correção manual de contagem');
    try {
      // Grava a diferença em relação ao que estava na tela, não o valor
      // absoluto: um pagamento confirmado entre abrir o formulário e salvar
      // já debitou a peça, e o valor absoluto apagava esse débito.
      await updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(diff),
        history: arrayUnion(log),
        updatedAt: serverTimestamp(),
      });
      avisarEstoque([item.productId]);
      setActionFor(null);
      showToast(`Número corrigido. Agora: ${plural(newQty, 'peça', 'peças')} na loja.`, () =>
        reverseMovement(item, log),
      );
    } catch (err) {
      console.error('[estoque] falha ao corrigir', err);
      showToast('Não deu pra salvar, tenta de novo.');
    } finally {
      setSubmittingId(null);
    }
  }

  /** Desfaz só a última movimentação de um item, lançando o inverso dela -
   *  nunca apaga/edita o histórico existente, então a trilha de auditoria
   *  continua íntegra (dá pra ver que algo foi desfeito, e quando). */
  async function undoLast(item: InventoryItem) {
    // Última movimentação de peças: correções de reserva da auditoria
    // ('adjust') não se desfazem por aqui.
    // Movimentações de pedido (venda online, cancelamento) também ficam de
    // fora: desfazê-las aqui deixaria o estoque diferente do pedido.
    const last = [...(item.history ?? [])].reverse().find(m => (m.type === 'in' || m.type === 'out') && !m.source);
    if (!last) return;
    const { confirmed } = await confirmDialog({
      message: `Desfazer "${last.type === 'out' ? '−' : '+'}${last.quantity} · ${last.reason}"?`,
      confirmLabel: 'Desfazer',
    });
    if (!confirmed) return;
    setSubmittingId(item.id);
    try {
      await reverseMovement(item, last);
    } finally {
      setSubmittingId(null);
    }
  }

  function quickSale(item: InventoryItem) {
    applyMovement(item, 'out', 1, '');
  }
  function quickRestock(item: InventoryItem) {
    applyMovement(item, 'in', 1, '');
  }

  // "Avisar quando restar" salva ao sair do campo. Antes salvava calado (e
  // uma falha sumia sem aviso): agora o rótulo vira "Salvo" por um instante,
  // no mesmo lugar, e um erro aparece no aviso de baixo.
  const [thresholdSaved, setThresholdSaved] = useState<string | null>(null);
  const thresholdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  async function saveThreshold(item: InventoryItem, value: number) {
    if (!Number.isFinite(value) || value < 0 || value === item.lowStockThreshold) return;
    try {
      await updateDoc(doc(db, 'inventory', item.id), { lowStockThreshold: value });
      clearTimeout(thresholdTimer.current);
      setThresholdSaved(item.id);
      thresholdTimer.current = setTimeout(() => setThresholdSaved(null), 1600);
    } catch (err) {
      console.error('[estoque] aviso de estoque baixo', err);
      setThresholdDraft(d => {
        const { [item.id]: _, ...rest } = d;
        return rest;
      });
      showToast('Não deu pra salvar o aviso. Tenta de novo.');
    }
  }

  const changedCount = useMemo(
    () =>
      Object.entries(countDraft).filter(([id, v]) => {
        const item = items.find(i => i.id === id);
        return item && v !== item.quantity;
      }).length,
    [countDraft, items],
  );

  // Contagem em andamento se perdia ao tocar em outra aba do painel.
  useUnsavedGuard(mode === 'contagem' && changedCount > 0 && !savingCount, {
    message: 'Sair sem salvar a contagem?',
    detail: `${changedCount} ${changedCount === 1 ? 'item contado ainda não foi salvo' : 'itens contados ainda não foram salvos'}.`,
  });

  async function exitCountMode() {
    if (changedCount > 0) {
      const { confirmed } = await confirmDialog({
        message: 'Sair da contagem sem salvar?',
        detail: `${changedCount} ${changedCount === 1 ? 'item contado vai' : 'itens contados vão'} se perder.`,
        confirmLabel: 'Sair sem salvar',
        cancelLabel: 'Continuar contando',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setCountDraft({});
    setMode('dia');
  }

  function enterCountMode() {
    setActionFor(null);
    setCountDraft({});
    setMode('contagem');
  }

  // Peças de pedidos pagos/em separação ainda estão na prateleira, mas já
  // saíram do estoque do site (são descontadas no pagamento). A contagem
  // física inclui essas peças, então elas são descontadas aqui: antes iam
  // direto pro estoque e o site vendia de novo o que já estava vendido.
  async function loadCommitted(): Promise<Record<string, number>> {
    const snap = await getDocs(query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing'])));
    const out: Record<string, number> = {};
    for (const d of snap.docs) {
      const lines = expandStockLines((d.data().items ?? []) as Parameters<typeof expandStockLines>[0]);
      for (const line of lines) out[line.sku] = (out[line.sku] ?? 0) + line.quantity;
    }
    return out;
  }

  // Trava desde o primeiro toque: a leitura dos pedidos e o confirm vêm
  // antes do setSavingCount, e um toque duplo nesse meio tempo gravava a
  // contagem duas vezes (histórico com movimentações em dobro).
  const savingCountRef = useRef(false);
  async function saveCount() {
    if (savingCountRef.current) return;
    savingCountRef.current = true;
    try {
      await saveCountInner();
    } finally {
      savingCountRef.current = false;
    }
  }

  async function saveCountInner() {
    let committed: Record<string, number>;
    try {
      committed = await loadCommitted();
    } catch (err) {
      console.error('[estoque] falha ao ler pedidos pagos', err);
      showToast('Não deu pra conferir os pedidos pagos agora, tenta de novo.');
      return;
    }
    const target = (item: { id: string }) => {
      const shelf = countDraft[item.id];
      if (shelf === undefined || !Number.isFinite(shelf)) return undefined;
      return Math.max(0, shelf - (committed[item.id] ?? 0));
    };
    const bigJumps = items.filter(item => {
      const v = target(item);
      return v !== undefined && Math.abs(v - item.quantity) >= 50;
    });
    if (bigJumps.length > 0) {
      const { confirmed } = await confirmDialog({
        message: `${bigJumps.length === 1 ? 'Um item teve' : `${bigJumps.length} itens tiveram`} uma mudança de 50 unidades ou mais`,
        detail: `Ex: "${bigJumps[0].productName}" de ${bigJumps[0].quantity} para ${target(bigJumps[0])}. Confere se não foi erro de digitação. Salvar mesmo assim?`,
        confirmLabel: 'Salvar mesmo assim',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setSavingCount(true);
    try {
      const batch = writeBatch(db);
      let changed = 0;
      const produtos: string[] = [];
      for (const item of items) {
        const newQty = target(item);
        if (newQty === undefined || newQty === item.quantity) continue;
        const diff = newQty - item.quantity;
        changed++;
        produtos.push(item.productId);
        // Diferença, não valor absoluto: um pagamento confirmado entre a
        // leitura dos pedidos e o commit já debitou a peça; gravar newQty
        // apagava esse débito e criava estoque fantasma.
        batch.update(doc(db, 'inventory', item.id), {
          quantity: increment(diff),
          history: arrayUnion(baseLog(diff > 0 ? 'in' : 'out', Math.abs(diff), 'Contagem geral do estoque')),
          updatedAt: serverTimestamp(),
        });
      }
      if (changed > 0) {
        await batch.commit();
        avisarEstoque(produtos);
      }
      showToast(
        changed > 0
          ? `Contagem salva, ${changed} ${changed === 1 ? 'item atualizado' : 'itens atualizados'}.`
          : 'Nada mudou desde a última contagem.',
      );
      setMode('dia');
    } catch (err) {
      console.error('[estoque] falha ao salvar contagem', err);
      showToast('Não deu pra salvar a contagem, tenta de novo.');
    } finally {
      setSavingCount(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="skeleton h-[72px] rounded-xl" />
        ))}
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl">
        <PanelErrorState message="Não foi possível carregar o estoque." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-col gap-4">
        <div>
          <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Estoque</h1>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
            {mode === 'contagem'
              ? 'Digite quantas peças você tem em mãos de cada item agora.'
              : subview === 'mapa'
                ? 'Tudo o que tem na loja, separado por tamanho. Toque numa pilha para ver a foto.'
                : subview === 'grade'
                  ? 'Toque nas fotos abaixo pra registrar vendas e chegadas de mercadoria.'
                  : 'Toque em Vendi 1 ou Chegou 1. Para outro número, toque em Corrigir o número.'}
          </p>
        </div>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          {/* Grade de colunas iguais: em 390px a fileira rolava de lado e
              "Modo contagem" aparecia cortado como "Modo". */}
          <div
            className={`grid ${mode === 'dia' ? 'grid-cols-4' : 'grid-cols-3'} border border-mist bg-white divide-x divide-mist overflow-hidden rounded-xl text-[15px] font-semibold text-mid sm:text-[12.5px] lg:flex lg:items-center dark:bg-warm`}
          >
            {mode === 'dia' && (
              <button
                onClick={() => setSubview(subview === 'lista' ? principal : 'lista')}
                className="flex flex-col items-center justify-center gap-1 px-1 py-2.5 text-center leading-tight transition-colors hover:bg-warm hover:text-ink sm:flex-row sm:gap-1.5 sm:px-3.5"
              >
                {subview !== 'lista' ? (
                  <>
                    <IconEdit size={13} />{' '}
                    <span>
                      <span className="sm:hidden">Corrigir</span>
                      <span className="hidden sm:inline">Corrigir número</span>
                    </span>
                  </>
                ) : (
                  <>
                    <IconImage size={13} />{' '}
                    <span className="whitespace-nowrap">{principal === 'mapa' ? 'Ver estoque' : 'Ver fotos'}</span>
                  </>
                )}
              </button>
            )}
            <Link
              href="/painel/estoque/historico"
              className="flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center leading-tight transition-colors hover:bg-warm hover:text-ink sm:flex-row sm:gap-1.5 sm:px-3.5"
            >
              <IconClock size={13} />{' '}
              <span>
                <span className="sm:hidden">Histórico</span>
                <span className="hidden sm:inline">Histórico geral</span>
              </span>
            </Link>
            {mode === 'dia' ? (
              <button
                onClick={enterCountMode}
                className="flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center leading-tight transition-colors hover:bg-warm hover:text-ink sm:flex-row sm:gap-1.5 sm:px-3.5"
              >
                <IconListCheck size={13} />{' '}
                <span>
                  <span className="sm:hidden">Contagem</span>
                  <span className="hidden sm:inline">Modo contagem</span>
                </span>
              </button>
            ) : (
              // Mesmo formato das vizinhas: em 390px "Sair da contagem" numa
              // linha só encostava nas bordas e o X sumia.
              <button
                onClick={exitCountMode}
                className="flex flex-col items-center justify-center gap-1 bg-ink px-2 py-2.5 text-center leading-tight font-bold text-paper sm:flex-row sm:gap-1.5 sm:px-3.5"
              >
                <IconX size={13} /> Sair da contagem
              </button>
            )}
            {/* No celular as etiquetas entram na mesma fileira: era mais um
                botão grande empurrando o estoque para baixo. */}
            <a
              href="/painel/estoque/pecas"
              className="flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center leading-tight transition-colors hover:bg-warm hover:text-ink lg:hidden"
            >
              <IconCamera size={13} /> <span aria-hidden="true">Etiquetas</span>
              <span className="sr-only">Etiquetas e leitor</span>
            </a>
          </div>
          {/* Link comum (recarrega): a câmera do leitor só libera na página
              aberta do zero, ver permissionsPolicy no proxy.ts. */}
          <a
            href="/painel/estoque/pecas"
            className="border border-mist bg-white hidden h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px] lg:flex lg:w-auto dark:bg-warm"
          >
            <IconCamera size={14} /> Etiquetas e leitor
          </a>
          <Link
            href="/painel/produtos/novo"
            className="hidden h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 sm:text-[13px] lg:flex lg:w-auto"
          >
            <span aria-hidden="true" className="text-[16px] leading-none">
              +
            </span>{' '}
            Novo produto
          </Link>
        </div>
      </div>

      {/* As duas telas principais: ver o estoque por tamanho ou vender e
          registrar chegada pelas fotos (a tela de antes). */}
      {mode === 'dia' && subview !== 'lista' && items.length > 0 && (
        <div
          role="tablist"
          aria-label="Tela do estoque"
          className="border border-mist relative mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-warm/70 p-1 lg:inline-grid lg:min-w-[420px]"
        >
          <SegmentPill
            index={subview === 'mapa' ? 0 : subview === 'grade' ? 1 : -1}
            count={2}
            inset={4}
            gap={4}
            className="bg-paper rounded-xl shadow-[0_2px_8px_-2px_rgb(30_18_8/0.25)]"
          />
          {(
            [
              ['mapa', 'Ver estoque', <IconBox key="i" size={15} />],
              ['grade', 'Vender / Chegou', <IconPlusCircle key="i" size={15} />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subview === id}
              onClick={() => setSubview(id)}
              className={`relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold transition-colors duration-200 sm:text-[13.5px] ${subview === id ? 'text-ink' : 'text-mid hover:text-ink'}`}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      )}

      {/* Aviso de estoque baixo ANTES da grade, com os nomes e um atalho pra
          lista filtrada: antes ficava no fim da página dizendo "destacados em
          amarelo abaixo", mas a grade de fotos não destaca nada. */}
      {mode === 'dia' && lowCount > 0 && (
        <div className="border mb-5 flex items-start gap-3 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 sm:items-center">
          <IconAlert size={18} className="mt-0.5 shrink-0 text-amber-600 sm:mt-0" />
          <p className="min-w-0 flex-1 text-[15px] text-amber-800 sm:text-[13px]">
            <strong>
              {lowCount} {lowCount === 1 ? 'item está' : 'itens estão'} quase acabando:
            </strong>{' '}
            {lowNames}
          </p>
          {!(subview === 'lista' && onlyLow) && (
            <button
              type="button"
              onClick={() => {
                setSubview('lista');
                setOnlyLow(true);
              }}
              className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-[15px] font-semibold text-amber-800 underline underline-offset-2 transition-colors hover:text-amber-900 sm:text-[13px]"
            >
              Ver quais
            </button>
          )}
        </div>
      )}

      {mode === 'dia' && subview === 'mapa' && (
        <MapaEstoque
          items={items}
          onVender={() => {
            setSubview('grade');
            window.scrollTo({ top: 0 });
          }}
          onCorrigir={item => {
            setSearch(item.productName || '');
            setOnlyLow(false);
            setSubview('lista');
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      {mode === 'dia' && subview === 'grade' && (
        <NovaVendaSheet embedded items={items} onDone={(msg, onUndo) => showToast(msg, onUndo)} />
      )}

      {mode === 'dia' && <InventoryAuditPanel />}

      {mode === 'contagem' && (
        <div className="border mb-5 rounded-xl border-blue-100 bg-blue-50 px-4 py-3 text-[15px] text-blue-900 sm:text-[13px]">
          Conte as peças <strong>que estão na loja agora</strong> e digite o número de cada uma. Conte também as já
          separadas para pedidos pagos. No fim, toque em Salvar contagem: só o que você mudou é salvo.
        </div>
      )}

      {(mode === 'contagem' || subview === 'lista') && (
        <>
          {items.length > 0 && (
            <div className="mb-4 flex items-center gap-3">
              <div className="relative flex-1">
                <svg
                  aria-hidden="true"
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchRef}
                  type="search"
                  placeholder="Buscar produto…"
                  aria-label="Buscar produto"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="border border-mist bg-paper peer w-full rounded-xl py-2.5 pr-3 pl-9 text-[15px] focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-sm"
                />
                <DicaAtalho />
              </div>
              {mode === 'dia' && lowCount > 0 && (
                <label className="border border-mist bg-paper flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2.5 text-[15px] text-mid select-none sm:text-[12px]">
                  <input type="checkbox" checked={onlyLow} onChange={e => setOnlyLow(e.target.checked)} />
                  Só acabando ({lowCount})
                </label>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="border border-mist bg-paper rounded-xl py-16 text-center">
              <IconBox size={40} className="mx-auto mb-3 text-mist" />
              <p className="text-[15px] text-mid">
                {search ? `Nenhum produto com "${search}".` : 'Nenhum produto no estoque ainda.'}
              </p>
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="mt-2 inline-flex min-h-11 items-center px-3 text-[15px] font-semibold text-clay-d underline underline-offset-2 sm:text-[14px] dark:text-clay"
                >
                  Apagar a busca
                </button>
              )}
              {!search && (
                <Link
                  href="/painel/produtos/novo"
                  className="mt-3 inline-block text-[15px] font-semibold text-clay sm:text-[12px]"
                >
                  Adicionar produto
                </Link>
              )}
            </div>
          ) : mode === 'contagem' ? (
            <div className="border border-mist bg-paper rounded-xl">
              {filtered.map((item, idx) => {
                const val = countDraft[item.id] ?? item.quantity;
                const mudou = val !== item.quantity;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2 px-4 py-3 transition-colors duration-200 ${mudou ? 'bg-clay/[0.06]' : ''} ${idx !== 0 ? 'border-mist border-t' : ''}`}
                  >
                    {/* Nome inteiro (cortado em "Lençol Casal Malha Bra…" não dava
                    para saber qual peça contar) e o número de antes quando muda:
                    a pessoa vê o que vai ser salvo. */}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[14px]">
                        {item.productName}
                      </p>
                      <p className="text-[15px] text-faint sm:text-[12px]">{variantLabel(item.variant)}</p>
                      {mudou && (
                        <p className="mt-0.5 text-[13px] font-semibold text-clay-d sm:text-[12px] dark:text-clay">
                          Antes: {item.quantity.toLocaleString('pt-BR')}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => setCountDraft(d => ({ ...d, [item.id]: Math.max(0, val - 1) }))}
                        aria-label={`Tirar 1 de ${item.productName}`}
                        className="border border-mist bg-white flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold text-mid transition-[background-color,transform] duration-100 active:scale-95 active:bg-warm dark:bg-warm"
                      >
                        <span aria-hidden="true">−</span>
                      </button>
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={val}
                        aria-label={`Quantidade em mãos de ${item.productName}, ${variantLabel(item.variant)}`}
                        // Ao tocar, o número fica selecionado: digitar a contagem troca o valor
                        // em vez de grudar no que estava ("5" virava "57").
                        onFocus={e => e.currentTarget.select()}
                        enterKeyHint="next"
                        data-contagem
                        // O teclado do celular mostra "Próximo": agora ele leva ao
                        // item de baixo, já selecionado (antes não fazia nada). No
                        // último, vai para o Salvar.
                        onKeyDown={e => {
                          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          const todos = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-contagem]'));
                          const prox = todos[todos.indexOf(e.currentTarget) + 1];
                          if (prox) {
                            prox.focus();
                            prox.scrollIntoView({ block: 'nearest' });
                          } else document.getElementById('salvar-contagem')?.focus();
                        }}
                        onChange={e => setCountDraft(d => ({ ...d, [item.id]: Number(e.target.value) }))}
                        className="border-mist bg-white tabular-nums h-11 w-14 border-y text-center font-bold text-ink focus:ring-2 focus:ring-clay-l/20 focus:outline-none dark:bg-warm"
                      />
                      <button
                        type="button"
                        onClick={() => setCountDraft(d => ({ ...d, [item.id]: val + 1 }))}
                        aria-label={`Somar 1 a ${item.productName}`}
                        className="border border-mist bg-white flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold text-mid transition-[background-color,transform] duration-100 active:scale-95 active:bg-warm dark:bg-warm"
                      >
                        <span aria-hidden="true">+</span>
                      </button>
                    </div>
                  </div>
                );
              })}
              {/* above-panel-tabbar: no celular fica acima da barra de baixo
              (antes "sticky bottom-4" nunca grudava, o main rolava junto). */}
              {/* Linha vazia do tamanho do botão: antes o "Salvar contagem"
              ficava em cima do último item e escondia o + dele. */}
              <div aria-hidden="true" className="h-[72px]" />
              <div className="above-panel-tabbar pointer-events-none sticky z-10 -mt-[72px] flex justify-end px-4 py-3 [&>*]:pointer-events-auto">
                <button
                  id="salvar-contagem"
                  onClick={saveCount}
                  disabled={savingCount}
                  aria-busy={savingCount}
                  className="flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-paper shadow-lg transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50 sm:text-[13px]"
                >
                  <BusyLabel
                    busy={savingCount}
                    spinner="light"
                    busyText="Salvando…"
                    idle={
                      <span>
                        Salvar contagem
                        {changedCount > 0 && (
                          <>
                            {' '}
                            (<Rolling value={changedCount} className="tabular-nums" />)
                          </>
                        )}
                      </span>
                    }
                  />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {groups.map(group => (
                <div key={group.productId}>
                  {/* Nome quebra, a contagem não: antes "20" virar "19" mudava a
                  quebra das duas linhas e a lista inteira pulava ao tocar em Vendi 1. */}
                  {/* Com um tamanho/cor só, o cabeçalho repetia o nome do cartão logo abaixo. */}
                  {group.list.length > 1 && (
                    <div className="mb-2 flex items-baseline justify-between gap-3 px-0.5">
                      <p className="min-w-0 text-[15px] font-bold text-ink sm:text-[13px]">{group.productName}</p>
                      <p className="tabular-nums shrink-0 text-[13px] whitespace-nowrap text-faint sm:text-[12px]">
                        {group.list.length} opções ·{' '}
                        {(() => {
                          const n = group.list.reduce((s, i) => s + available(i), 0);
                          return plural(n, 'peça para vender', 'peças para vender');
                        })()}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-col gap-2.5">
                    {group.list.map(item => {
                      const low = isLow(item);
                      const avail = available(item);
                      const action = actionFor?.id === item.id ? actionFor.kind : null;
                      const threshold = thresholdDraft[item.id] ?? item.lowStockThreshold;
                      const history = [...(item.history || [])].reverse().slice(0, 10);
                      const expanded = expandedId === item.id;
                      const busy = submittingId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`border ${low ? 'border-amber-200 bg-amber-50' : 'border-mist bg-paper'}`}
                        >
                          {/* Linha compacta -- sempre visível, pensada pra polegar */}
                          <button
                            onClick={() => setExpandedId(e => (e === item.id ? null : item.id))}
                            aria-expanded={expanded}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[15px] leading-snug font-semibold text-ink">{item.productName}</p>
                              <p className="text-[15px] text-faint sm:text-[13px]">{variantLabel(item.variant)}</p>
                            </div>
                            {low && <IconAlert size={16} className="shrink-0 text-amber-600" />}
                            <div className="shrink-0 text-right leading-none">
                              {/* "Vendi 1": o 5 desce rolando para 4, no lugar (antes trocava seco). */}
                              <p className={`tabular-nums text-xl font-bold ${low ? 'text-amber-600' : 'text-ink'}`}>
                                <Rolling value={avail}>{avail.toLocaleString('pt-BR')}</Rolling>
                              </p>
                              <p className="mt-1 text-[13px] text-faint sm:text-[12px]">para vender</p>
                            </div>
                            <svg
                              aria-hidden="true"
                              className={`shrink-0 text-faint transition-transform ${expanded ? 'rotate-180' : ''}`}
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>

                          {/* Ações rápidas -- 1 toque cobre o caso mais comum (vender/repor 1 unidade) */}
                          {/* O + sozinho não dizia o que fazia e "Outra qtd. / mais" era
                    abreviação: agora cada botão diz a ação em palavras. */}
                          <div className="grid grid-cols-2 gap-2 px-4 pb-3">
                            <button
                              onClick={() => quickSale(item)}
                              disabled={busy}
                              className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-ink text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50 sm:text-[14px]"
                            >
                              <IconMinusCircle size={16} /> Vendi 1
                            </button>
                            <button
                              onClick={() => quickRestock(item)}
                              disabled={busy}
                              className="border border-mist bg-paper flex h-12 items-center justify-center gap-1.5 rounded-xl text-[15px] font-bold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50 sm:text-[14px]"
                            >
                              <IconPlusCircle size={16} /> Chegou 1
                            </button>
                            {!expanded && (
                              <button
                                onClick={() => setExpandedId(item.id)}
                                disabled={busy}
                                className="col-span-2 -mb-1 flex min-h-11 items-center justify-center gap-1 text-[15px] font-semibold text-clay-d transition-colors hover:text-ink disabled:opacity-50 sm:text-[13px] dark:text-clay"
                              >
                                Vendeu ou chegou mais de 1? Corrigir o número
                              </button>
                            )}
                          </div>

                          {expanded && (
                            <div className="border-mist flex flex-col gap-3.5 border-t border-dashed px-4 pt-3.5 pb-4">
                              <div className="grid grid-cols-2 gap-3">
                                <div className="bg-white border border-mist rounded-xl px-3 py-2.5 text-center dark:bg-warm">
                                  <p className="mb-1 text-[13px] leading-tight font-semibold text-faint sm:text-[12px]">
                                    Separadas para pedidos
                                  </p>
                                  <p className="text-lg font-bold text-mid">{item.reserved}</p>
                                </div>
                                <div className="bg-white border border-mist rounded-xl px-3 py-2.5 text-center dark:bg-warm">
                                  <p
                                    className={`mb-1 text-[15px] leading-tight font-semibold transition-colors duration-150 sm:text-[12px] ${thresholdSaved === item.id ? 'text-emerald-700 dark:text-emerald-400' : 'text-faint'}`}
                                  >
                                    <SwapText
                                      show={thresholdSaved === item.id ? 'Aviso salvo' : 'Me avisar quando restar'}
                                      options={['Me avisar quando restar', 'Aviso salvo']}
                                    />
                                  </p>
                                  <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    value={threshold}
                                    onFocus={ev => ev.currentTarget.select()}
                                    enterKeyHint="done"
                                    onKeyDown={ev => {
                                      if (ev.key === 'Enter') {
                                        ev.preventDefault();
                                        ev.currentTarget.blur();
                                      }
                                    }}
                                    aria-label={`Avisar quando restar, ${item.productName}, ${variantLabel(item.variant)}`}
                                    onChange={ev =>
                                      setThresholdDraft(d => ({ ...d, [item.id]: Number(ev.target.value) }))
                                    }
                                    onBlur={ev => saveThreshold(item, Number(ev.target.value))}
                                    className="w-full rounded-xl border-none bg-transparent py-0 text-center text-lg font-bold text-mid focus:outline-none"
                                  />
                                </div>
                              </div>

                              {action ? (
                                <InlineActionForm
                                  item={item}
                                  kind={action}
                                  available={avail}
                                  submitting={busy}
                                  // O botão que abriu o formulário volta a existir só
                                  // depois de fechar: o foco vai para ele no quadro
                                  // seguinte (antes caía no começo da página).
                                  onCancel={() => {
                                    setActionFor(null);
                                    requestAnimationFrame(() =>
                                      document
                                        .querySelector<HTMLButtonElement>(
                                          `[data-acao="${CSS.escape(`${item.id}:${action}`)}"]`,
                                        )
                                        ?.focus(),
                                    );
                                  }}
                                  onConfirm={(qty, note) => {
                                    if (action === 'venda') applyMovement(item, 'out', qty, note);
                                    else if (action === 'entrada') applyMovement(item, 'in', qty, note);
                                    else applyCorrection(item, qty, note);
                                  }}
                                />
                              ) : (
                                // Uma ação por linha, em palavras do dia a dia: os três
                                // botões de 12px lado a lado ("Entrada + de 1") eram
                                // difíceis de ler e de acertar com o dedo.
                                <div className="flex flex-col gap-2">
                                  {(
                                    [
                                      ['venda', 'Vendi mais de 1', <IconMinusCircle key="i" size={16} />],
                                      ['entrada', 'Chegou mais de 1', <IconPlusCircle key="i" size={16} />],
                                      [
                                        'correcao',
                                        'Corrigir o número (contei e está diferente)',
                                        <IconEdit key="i" size={16} />,
                                      ],
                                    ] as const
                                  ).map(([kind, label, icon]) => (
                                    <button
                                      key={kind}
                                      data-acao={`${item.id}:${kind}`}
                                      onClick={() => setActionFor({ id: item.id, kind })}
                                      disabled={busy}
                                      className="border border-mist bg-paper flex min-h-12 items-center gap-2 rounded-xl px-4 text-left text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.98] disabled:opacity-50 sm:text-[14px]"
                                    >
                                      <span className="shrink-0 text-mid">{icon}</span> {label}
                                    </button>
                                  ))}
                                </div>
                              )}

                              <div>
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                  <p className="text-[15px] font-semibold text-mid sm:text-[13px]">
                                    Últimas mudanças{item.history?.length ? ` (${item.history.length})` : ''}
                                  </p>
                                  <a
                                    href={`/painel/estoque/pecas?etiquetar=${encodeURIComponent(item.id)}`}
                                    aria-label={`Gerar etiqueta, ${item.productName}, ${variantLabel(item.variant)}`}
                                    className="-my-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink sm:text-[12px]"
                                  >
                                    <IconPrint size={12} /> Gerar etiqueta
                                  </a>
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  {history.length === 0 ? (
                                    <p className="text-[13px] text-faint sm:text-[12px]">
                                      Nada mudou nesta peça ainda.
                                    </p>
                                  ) : (
                                    history.map((m, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center justify-between text-[13px] sm:text-[12px]"
                                      >
                                        <span
                                          className={
                                            m.type === 'out'
                                              ? 'text-red-600'
                                              : m.type === 'adjust'
                                                ? 'text-faint'
                                                : 'text-emerald-700'
                                          }
                                        >
                                          {m.type === 'out' ? '−' : m.type === 'adjust' ? '±' : '+'}
                                          {m.quantity} · {m.source ? `${ORDER_STOCK_SOURCE_LABEL[m.source]} · ` : ''}
                                          {m.reason}
                                          {m.by ? ` (${m.by})` : ''}
                                        </span>
                                        <span className="ml-2 flex shrink-0 items-center gap-2 text-faint">
                                          {timeAgo(m.date)}
                                          {i === 0 && m.type !== 'adjust' && !m.source && (
                                            <button
                                              onClick={() => undoLast(item)}
                                              disabled={busy}
                                              className="-my-3 min-h-11 px-1 text-red-700 underline disabled:opacity-50"
                                            >
                                              Desfazer
                                            </button>
                                          )}
                                        </span>
                                      </div>
                                    ))
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <Toast
        open={!!toast}
        duration={toast?.onUndo ? 5000 : 2600}
        onTimeout={() => setToast(null)}
        resetKey={toast}
        className="above-panel-tabbar-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:w-auto"
      >
        {toast && (
          <div className="flex items-center gap-3 rounded-lg bg-ink px-5 py-3 text-[15px] font-semibold text-paper shadow-lg sm:text-[13px]">
            <IconCheck size={14} className="shrink-0" />
            <span className="flex-1">{toast.msg}</span>
            {toast.onUndo && (
              <button
                onClick={() => {
                  toast.onUndo!();
                  setToast(null);
                }}
                className="-my-3 -mr-2 min-h-11 shrink-0 px-2 underline decoration-white/50 underline-offset-2 hover:decoration-white"
              >
                Desfazer
              </button>
            )}
          </div>
        )}
      </Toast>
    </div>
  );
}

function InlineActionForm({
  item,
  kind,
  available,
  submitting,
  onCancel,
  onConfirm,
}: {
  item: InventoryItem;
  kind: 'venda' | 'entrada' | 'correcao';
  available: number;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (qty: number, note: string) => void;
}) {
  const [qty, setQty] = useState(kind === 'correcao' ? item.quantity : 1);
  const [note, setNote] = useState('');
  const qtyId = useId();
  const noteId = useId();
  const title =
    kind === 'venda'
      ? 'Quantas você vendeu na loja?'
      : kind === 'entrada'
        ? 'Quantas chegaram?'
        : 'Quantas peças você tem agora, contando na mão?';
  const qtyLabel = kind === 'correcao' ? 'Tenho agora' : 'Quantidade';
  const placeholder =
    kind === 'venda'
      ? 'Ex.: cliente do bairro'
      : kind === 'entrada'
        ? 'Ex.: chegou do fornecedor'
        : 'Ex.: contei na terça';

  return (
    // Formulário de verdade: Enter no número ou na observação confirma, Esc
    // cancela (antes só o toque nos botões fazia algo).
    <form
      onSubmit={e => {
        e.preventDefault();
        if (!submitting) onConfirm(qty, note);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape' && !submitting) {
          e.preventDefault();
          onCancel();
        }
      }}
      className="border bg-white flex flex-col gap-2.5 rounded-xl border-clay-l/30 p-3 dark:bg-warm"
    >
      <p className="text-[15px] font-bold text-ink sm:text-[14px]">{title}</p>
      {kind === 'correcao' && (
        <p className="-mt-1 text-[15px] text-mid sm:text-[12.5px]">
          O sistema tinha {plural(item.quantity, 'peça', 'peças')}. Digite o número certo e confirme.
        </p>
      )}
      <div className="flex gap-2">
        <div className="w-24 shrink-0">
          <label htmlFor={qtyId} className="mb-1 block text-[15px] font-semibold text-mid sm:text-[12px]">
            {qtyLabel}
          </label>
          <input
            id={qtyId}
            type="number"
            min={0}
            inputMode="numeric"
            value={qty}
            autoFocus
            disabled={submitting}
            // Abre com o número selecionado: digitar 3 troca o 1 por 3 (antes virava 13).
            onFocus={e => e.currentTarget.select()}
            enterKeyHint="done"
            onChange={e => setQty(Number(e.target.value))}
            className="border h-12 w-full rounded-xl border-clay-l/40 text-center text-[18px] font-bold focus:outline-none disabled:opacity-50"
          />
        </div>
        <div className="flex-1">
          <label htmlFor={noteId} className="mb-1 block text-[15px] font-semibold text-mid sm:text-[12px]">
            Anotação <span className="font-normal text-faint">(se quiser)</span>
          </label>
          <input
            id={noteId}
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={placeholder}
            disabled={submitting}
            enterKeyHint="done"
            className="border border-mist h-12 w-full rounded-xl px-3 text-[16px] focus:ring-2 focus:ring-clay-l/20 focus:outline-none disabled:opacity-50"
          />
        </div>
      </div>
      {kind !== 'correcao' && (
        <p className="text-[15px] text-faint sm:text-[12.5px]">
          Tem {plural(available, 'peça', 'peças')} para vender agora.
        </p>
      )}
      <div className="mt-0.5 flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting || undefined}
          className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-ink text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50 sm:text-[14px]"
        >
          <IconCheck size={14} /> {submitting ? 'Salvando…' : 'Confirmar'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="border border-mist h-12 flex-1 rounded-xl text-[15px] font-semibold text-mid transition-colors hover:bg-warm disabled:opacity-50 sm:text-[14px]"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
