'use client';
import { doc, getDoc, writeBatch, increment, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import {
  IconBox,
  IconCheck,
  IconX,
  IconSearch,
  IconReceipt,
  IconMinusCircle,
  IconPlusCircle,
} from '@/components/ui/Icon';
import { Thumb } from '@/components/ui/Thumb';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { db } from '@/lib/firebase/db';
import { useFullscreenOverlay } from '@/lib/hooks/useFullscreenOverlay';
import { useOverlayBehavior } from '@/lib/hooks/useOverlay';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { avisarEstoque } from '@/lib/inventory/avisarEstoque';
import { nextTapDelta, shouldConfirmRapidTap, applyTapDelta } from '@/lib/inventory/inventoryTap';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';
import { vibrate } from '@/lib/shared/haptics';
import { plural } from '@/lib/shared/plural';
import { foldText } from '@/lib/shared/text';
import { staffActor } from '@/lib/staff/staffActor';
import type { MovementLog } from '@/types';

interface InventoryItem {
  id: string;
  productId: string;
  productName?: string;
  sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
  reserved: number;
  lowStockThreshold: number;
  history?: MovementLog[];
}

// No celular 4 colunas deixavam a foto pequena demais pra acertar o toque.
const COL_OPTIONS_MOBILE = [2, 3];
const COL_OPTIONS_DESKTOP = [3, 4, 5, 6, 8];
const COLS_KEY = 'mikma_estoque_grid_cols';

export function NovaVendaSheet({
  items,
  onClose,
  onDone,
  embedded = false,
}: {
  items: InventoryItem[];
  onClose?: () => void;
  onDone: (msg: string, onUndo?: () => void) => void;
  /** Se true, renderiza dentro da página normal (sem tela cheia, sem X de fechar). */
  embedded?: boolean;
}) {
  const { user } = useAuth();
  const [mode, setMode] = useState<'venda' | 'reposicao'>('venda');
  const viewportHeight = useFullscreenOverlay(!embedded);
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlayBehavior({ active: !embedded, onClose: () => onClose?.(), panelRef });
  // Em tela pequena, 5-6 colunas deixam a foto minúscula e difícil de tocar
  // certo, por isso o conjunto de opções (e o padrão) muda conforme o
  // tamanho da tela, em vez de oferecer sempre as mesmas 3-6 colunas.
  const [isMobile, setIsMobile] = useState(true);
  const [cols, setCols] = useState(2);
  const [search, setSearch] = useState('');
  const [deltas, setDeltas] = useState<Record<string, number>>({}); // negativo = venda, positivo = reposição
  const [images, setImages] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    function applyForViewport(mobile: boolean) {
      setIsMobile(mobile);
      const options = mobile ? COL_OPTIONS_MOBILE : COL_OPTIONS_DESKTOP;
      const saved = Number(readLocal(COLS_KEY));
      setCols(options.includes(saved) ? saved : mobile ? 2 : 4);
    }
    applyForViewport(!mq.matches);
    const onChange = (e: MediaQueryListEvent) => applyForViewport(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const ids = Array.from(new Set(items.map(i => i.productId))).filter(id => !(id in images));
    if (ids.length === 0) return;
    (async () => {
      const entries = await Promise.all(
        ids.map(async id => {
          try {
            const snap = await getDoc(doc(db, 'products', id));
            const imgs = snap.exists() ? (snap.data().images as string[] | undefined) : undefined;
            return [id, imgs?.[0] || ''] as const;
          } catch {
            return [id, ''] as const;
          }
        }),
      );
      setImages(prev => ({ ...prev, ...Object.fromEntries(entries) }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  function changeCols(n: number) {
    setCols(n);
    writeLocal(COLS_KEY, String(n));
  }

  async function tap(item: InventoryItem) {
    const cur = deltas[item.id] || 0;
    const next = nextTapDelta(mode, cur);

    if (shouldConfirmRapidTap(cur, next)) {
      vibrate([20, 60, 20]);
      const { confirmed } = await confirmDialog({
        message: `${Math.abs(next)} toques seguidos em "${item.productName}"`,
        detail: `Confere se não foi sem querer. Continuar como ${mode === 'venda' ? plural(Math.abs(next), 'venda', 'vendas') : plural(Math.abs(next), 'chegada', 'chegadas')}?`,
        confirmLabel: 'Continuar',
      });
      if (!confirmed) return;
    } else {
      vibrate(15);
    }

    setDeltas(d => applyTapDelta(d, item.id, next));
  }

  const soldToday = useMemo(() => {
    const todayStr = new Date().toDateString();
    return items.reduce((sum, item) => {
      const logs = item.history || [];
      const todayOut = logs
        .filter(l => l.type === 'out' && new Date(l.date).toDateString() === todayStr)
        .reduce((s, l) => s + l.quantity, 0);
      return sum + todayOut;
    }, 0);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (!search) return items;
    const q = foldText(search);
    return items.filter(
      i =>
        foldText(i.productName || '').includes(q) ||
        foldText(variantLabel(i.variant)).includes(q) ||
        foldText(i.sku || '').includes(q),
    );
  }, [items, search]);

  const pendingEntries = Object.entries(deltas).filter(([, d]) => d !== 0);
  const pendingCount = pendingEntries.length;
  const pendingUnits = pendingEntries.reduce((s, [, d]) => s + Math.abs(d), 0);
  // Toques marcados e não confirmados se perdiam ao trocar de aba.
  useUnsavedGuard(embedded && pendingCount > 0 && !saving, {
    message: 'Sair sem confirmar?',
    detail: `${pendingCount} ${pendingCount === 1 ? 'produto marcado ainda não foi salvo' : 'produtos marcados ainda não foram salvos'}.`,
  });

  function clearAll() {
    setDeltas({});
  }

  async function confirmAll() {
    if (pendingCount === 0 || saving) return;
    const withItems = pendingEntries
      .map(([id, delta]) => ({ item: items.find(i => i.id === id), delta }))
      .filter((e): e is { item: InventoryItem; delta: number } => !!e.item);

    const overAvail = withItems.filter(
      ({ item, delta }) => delta < 0 && Math.abs(delta) > item.quantity - item.reserved,
    );
    if (overAvail.length > 0) {
      const { confirmed } = await confirmDialog({
        message: `${overAvail.length === 1 ? 'Um item vai ficar' : `${overAvail.length} itens vão ficar`} negativo no estoque`,
        detail: `Ex: "${overAvail[0].item.productName} · ${variantLabel(overAvail[0].item.variant)}". Confere antes de continuar. Salvar mesmo assim?`,
        confirmLabel: 'Salvar mesmo assim',
        variant: 'danger',
      });
      if (!confirmed) return;
    }

    setSaving(true);
    const batchId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const logs: Array<{ itemId: string; log: MovementLog }> = [];
    const batch = writeBatch(db);
    for (const { item, delta } of withItems) {
      const qty = Math.abs(delta);
      const type: 'in' | 'out' = delta < 0 ? 'out' : 'in';
      const log: MovementLog = {
        type,
        quantity: qty,
        reason: type === 'out' ? 'Venda presencial (loja física)' : 'Reposição de estoque',
        date: new Date().toISOString(),
        saleId: batchId,
        by: staffActor(user),
      };
      logs.push({ itemId: item.id, log });
      batch.update(doc(db, 'inventory', item.id), {
        quantity: increment(delta),
        history: arrayUnion(log),
        updatedAt: serverTimestamp(),
      });
    }

    // Não espera o servidor confirmar pra liberar a tela: o Firestore já
    // aplica a mudança no cache local na hora (é o que o resto do painel
    // lê pra mostrar o número novo) e guarda o envio numa fila que sincroniza
    // sozinha quando a internet melhorar. Com wifi ruim de loja, esperar o
    // "ok" do servidor podia deixar o vendedor com a tela travada minutos -
    // aqui ele bate, sente a vibração, e já pode atender o próximo cliente.
    const commitPromise = batch.commit();
    vibrate([15, 40, 15]);

    const sales = withItems.filter(e => e.delta < 0).length;
    const restocks = withItems.filter(e => e.delta > 0).length;
    const parts = [];
    if (sales > 0) parts.push(`${sales} ${sales === 1 ? 'venda' : 'vendas'}`);
    if (restocks > 0) parts.push(`${restocks} ${restocks === 1 ? 'reposição' : 'reposições'}`);

    const offlineNote =
      typeof navigator !== 'undefined' && !navigator.onLine
        ? ' Sem internet agora, vai sincronizar sozinho assim que voltar.'
        : '';
    onDone(`Registrado: ${parts.join(' e ')} (${plural(pendingUnits, 'peça', 'peças')}).${offlineNote}`, async () => {
      try {
        const undoBatch = writeBatch(db);
        for (const { itemId, log } of logs) {
          undoBatch.update(doc(db, 'inventory', itemId), {
            quantity: increment(log.type === 'out' ? log.quantity : -log.quantity),
            history: arrayUnion({
              type: log.type === 'out' ? 'in' : 'out',
              quantity: log.quantity,
              reason: `Desfeito: ${log.reason}`,
              date: new Date().toISOString(),
              saleId: batchId,
              by: staffActor(user),
            }),
            updatedAt: serverTimestamp(),
          });
        }
        await undoBatch.commit();
        avisarEstoque(withItems.map(e => e.item.productId));
      } catch (err) {
        console.error('[nova-venda] falha ao desfazer', err);
        // Sem o aviso o vendedor achava que tinha desfeito e o estoque ficava baixado.
        onDone('Não deu para desfazer. O estoque continua com a venda, confira esses produtos.');
      }
    });
    setDeltas({});
    setSaving(false);

    // A tela já seguiu em frente (o vendedor não espera isso). Só se der um
    // erro de verdade, não simplesmente "ainda sem sincronizar", que avisa,
    // porque isso não se resolve sozinho quando a internet voltar.
    commitPromise.then(
      () => avisarEstoque(withItems.map(e => e.item.productId)),
      err => {
        console.error('[nova-venda] falha ao sincronizar', err);
        onDone('Atenção: uma venda não terminou de salvar (erro, não só rede fraca), confira o estoque desse produto.');
      },
    );
  }

  return (
    <div
      ref={panelRef}
      tabIndex={embedded ? undefined : -1}
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? undefined : 'Registrar movimentação'}
      className={
        embedded ? 'flex flex-col' : 'bg-paper overlay-enter fixed inset-0 z-[60] flex h-[100dvh] flex-col outline-none'
      }
      style={!embedded && viewportHeight ? { height: viewportHeight } : undefined}
    >
      {/* Cabeçalho */}
      <div className={`flex shrink-0 flex-col gap-3 px-4 py-3 ${embedded ? '' : 'border-mist border-b'}`}>
        {!embedded && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-[15px] font-bold text-ink">Registrar movimentação</p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-faint transition-[color,background-color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90"
              aria-label="Fechar"
            >
              <IconX size={20} />
            </button>
          </div>
        )}

        {/* Venda ou Reposição */}
        <div className="border border-mist bg-white grid grid-cols-2 rounded-xl p-1 dark:bg-warm">
          <button
            onClick={() => setMode('venda')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-3 text-[15px] font-bold tracking-normal normal-case transition-colors ${mode === 'venda' ? 'bg-ink text-paper' : 'text-mid'}`}
          >
            <IconMinusCircle size={15} /> Vender
          </button>
          <button
            onClick={() => setMode('reposicao')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-3 text-[15px] font-bold tracking-normal normal-case transition-colors ${mode === 'reposicao' ? 'bg-emerald-600 text-white' : 'text-mid'}`}
          >
            <IconPlusCircle size={15} /> <span className="sm:hidden">Chegou</span>
            <span className="hidden sm:inline">Chegou mercadoria</span>
          </button>
        </div>

        {soldToday > 0 && (
          <p className="-mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 sm:text-[12px] dark:text-emerald-500">
            <IconReceipt size={13} /> {soldToday} {soldToday === 1 ? 'peça vendida' : 'peças vendidas'} hoje
          </p>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <IconSearch size={13} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
            <input
              type="search"
              aria-label="Buscar produto"
              placeholder="Buscar"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="border border-mist bg-white w-full rounded-xl py-2 pr-2 pl-8 text-[15px] focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-[13px] dark:bg-warm"
            />
          </div>
          <div className="border border-mist bg-white flex shrink-0 items-center rounded-xl dark:bg-warm">
            <span className="flex items-center pr-1 pl-2.5 text-[13px] leading-tight text-faint sm:text-[12px]">
              Fotos por linha
            </span>
            {(isMobile ? COL_OPTIONS_MOBILE : COL_OPTIONS_DESKTOP).map(n => (
              <button
                key={n}
                onClick={() => changeCols(n)}
                title={`${n} fotos por linha`}
                className={`h-10 w-10 rounded-lg text-[15px] font-bold transition-colors sm:text-[12.5px] ${cols === n ? 'bg-ink text-paper' : 'text-mid hover:bg-warm'}`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <p className="-mt-1.5 text-[15px] text-faint sm:text-[13px]">
          Toque na foto = 1 peça. Errou? Toque em Limpar lá embaixo.
        </p>
      </div>

      {/* Grid */}
      <div className={embedded ? 'py-4' : 'flex-1 overflow-y-auto px-4 py-4'}>
        {filteredItems.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-faint sm:text-[12px]">Nenhum produto encontrado.</p>
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
            {filteredItems.map(item => {
              const delta = deltas[item.id] || 0;
              const avail = item.quantity - item.reserved;
              const image = images[item.productId];
              return (
                <div key={item.id} className="flex flex-col gap-1">
                  {/* Nome inteiro em até 2 linhas (cortado em uma, "Lençol Casal Ma…"
                      não dizia qual era). Altura de 2 linhas sempre: as fotos
                      da mesma fileira ficam alinhadas. */}
                  <p
                    title={item.productName}
                    className="line-clamp-2 min-h-[2.5em] px-0.5 text-[15px] leading-tight font-semibold break-words text-ink sm:text-[13px]"
                  >
                    {item.productName}
                  </p>
                  <button
                    type="button"
                    onClick={() => tap(item)}
                    aria-label={`${item.productName}, ${variantLabel(item.variant)}: ${avail.toLocaleString('pt-BR')} em estoque`}
                    className={`relative aspect-square overflow-hidden rounded-2xl border-2 transition-colors ${
                      delta < 0 ? 'border-red-500' : delta > 0 ? 'border-emerald-500' : 'border-mist'
                    }`}
                  >
                    {image ? (
                      <Thumb src={image} sizes="(min-width: 640px) 25vw, 50vw" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-warm">
                        <IconBox size={26} className="text-[#D8CDBE]" />
                      </span>
                    )}
                    {/* span e não div/p: dentro de <button> só cabe conteúdo de frase. */}
                    <span className="absolute inset-x-0 bottom-0 block bg-gradient-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1.5 text-left">
                      <span className="block text-[15px] leading-tight font-bold text-white sm:text-[13px]">
                        {/* Estoque baixo em destaque */}
                        <span
                          className={
                            avail <= item.lowStockThreshold
                              ? 'inline-block rounded-sm bg-amber-700 px-1.5 text-white'
                              : undefined
                          }
                        >
                          {avail.toLocaleString('pt-BR')} em estoque
                        </span>
                      </span>
                    </span>
                    {delta !== 0 && (
                      <>
                        <span
                          className={`absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full text-[13px] leading-none font-bold text-white sm:text-[12px] ${delta < 0 ? 'bg-red-600' : 'bg-emerald-500'}`}
                        >
                          {delta < 0 ? '×' : '✓'}
                        </span>
                        <span
                          className={`absolute top-1 left-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[13px] leading-none font-bold text-white sm:text-[12px] ${delta < 0 ? 'bg-red-600' : 'bg-emerald-500'}`}
                        >
                          {delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`}
                        </span>
                      </>
                    )}
                  </button>
                  {/* Variação embaixo da foto, inteira: em cima dela, cortada
                      numa linha, "Único · Malha · Az…" não dizia qual era. */}
                  <p className="px-0.5 text-[15px] leading-snug break-words text-mid sm:text-[13px]">
                    {variantLabel(item.variant)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra de confirmação */}
      <div
        className={`bg-paper flex items-center gap-2 px-4 py-3 ${
          embedded
            ? // Só gruda com algo marcado: parada, a dica "Toque nos produtos"
              // cobria a última fileira de fotos à toa.
              `-mx-5 sm:mx-0 sm:rounded-2xl ${pendingCount > 0 || saving ? 'above-panel-tabbar border-mist sticky z-10 border-t shadow-[0_-4px_10px_rgba(0,0,0,0.06)] sm:border' : 'bg-transparent'}`
            : 'border-mist shrink-0 border-t'
        }`}
      >
        {pendingCount > 0 && (
          <button
            onClick={clearAll}
            disabled={saving}
            className="border border-mist shrink-0 rounded-xl px-3 py-3 text-[15px] font-semibold text-mid hover:bg-warm disabled:opacity-50 sm:text-[12px]"
          >
            Limpar
          </button>
        )}
        {pendingCount === 0 && !saving ? (
          // Sem nada marcado: só a dica (antes era um botão apagado com ✓,
          // parecia quebrado).
          <p className="flex h-12 flex-1 items-center justify-center text-[15px] text-faint sm:text-[13px]">
            Toque nos produtos acima
          </p>
        ) : (
          <button
            onClick={confirmAll}
            disabled={saving}
            className="flex h-12 flex-1 animate-fade-in items-center justify-center gap-2 rounded-xl bg-ink text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-40 sm:text-[13px]"
          >
            <IconCheck size={15} />
            {saving
              ? 'Salvando...'
              : `Confirmar (${pendingCount} ${pendingCount === 1 ? 'produto' : 'produtos'} · ${pendingUnits} ${pendingUnits === 1 ? 'peça' : 'peças'})`}
          </button>
        )}
      </div>
    </div>
  );
}
