'use client';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { PanelToast } from '@/components/panel/PanelToast';
import { ShortcutHint, useSearchShortcut } from '@/components/panel/SearchShortcut';
import { BulkEditModal } from '@/components/seller/BulkEditModal';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconSearch } from '@/components/ui/Icon';
import { readDraftName } from '@/lib/catalog/productDraft';
import { SIZES } from '@/lib/catalog/productOptions';
import { siteRuleFrom, type SitePriceRule } from '@/lib/catalog/sitePrice';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { awaitsServer, emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import type { Product } from '@/types';

import { useActionToast } from './ActionToast';
import { ProductFilters } from './ProductFilters';
import { BulkBar, ProductRow, ProductsEmpty, ProductsSkeleton } from './ProductRow';

// Onde a lista estava ao abrir um produto: na volta do "Editar", a tela
// continua no mesmo ponto (antes voltava para o topo), com a mesma busca.
const RETURN_KEY = 'painel-produtos-volta';
interface ReturnState {
  y: number;
  search: string;
  cat: string;
  size: string;
}

function readReturn(): ReturnState | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<ReturnState>) : null;
    return v && typeof v.y === 'number'
      ? { y: v.y, search: String(v.search ?? ''), cat: String(v.cat ?? ''), size: String(v.size ?? '') }
      : null;
  } catch {
    return null;
  }
}

/** Tamanho do produto (o da primeira variação); fronha avulsa é "unico". */
const sizeOf = (p: Product) => p.variants?.[0]?.size ?? '';

// Busca sem acento e sem caixa: no celular quase ninguém digita "ç" ou "ã"
// ("lencol queen" acha "Lençol Queen").
const stripAccents = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export default function PanelProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  // Qual ação está em curso em qual produto: antes um só "ocupado" fazia o
  // botão Apagar mostrar "Apagando…" enquanto só a visibilidade mudava.
  const [busy, setBusy] = useState<{ id: string; action: 'visivel' | 'apagar' } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loadError, setLoadError] = useState(false);
  // Cadastro que ficou pela metade neste aparelho (rascunho salvo sozinho).
  const draftName = useClientValue(readDraftName, null);
  const [cat, setCat] = useState('');
  const [size, setSize] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [notice, setNotice] = useState('');
  // Confirmação de salvar, esconder e apagar (some sozinha).
  const { toast, setToast } = useActionToast();
  // Regra do preço do site (acréscimo das Configurações), para a prévia da alteração em massa.
  const store = useStoreSettings();
  const rule: SitePriceRule | null = store.status === 'loading' ? null : siteRuleFrom(store.data);
  const pendingScroll = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);
  // Peças para vender de cada produto (estoque menos as separadas para pedidos).
  // null até o estoque carregar, para não piscar "sem estoque" na abertura.
  const [stock, setStock] = useState<Record<string, number> | null>(null);

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'inventory'),
        WAIT_FOR_SERVER,
        snap => {
          // Vazio só do aparelho: não é "sem estoque" em todos os produtos.
          if (awaitsServer(snap.empty, snap)) return;
          const total: Record<string, number> = {};
          for (const d of snap.docs) {
            const v = d.data() as { productId?: string; quantity?: number; reserved?: number };
            if (!v.productId) continue;
            total[v.productId] = (total[v.productId] ?? 0) + Math.max(0, (v.quantity ?? 0) - (v.reserved ?? 0));
          }
          setStock(total);
        },
        err => console.error('[painel/produtos] estoque:', err),
      ),
    [],
  );

  // Volta do "Editar": mesma busca e filtros (no primeiro retrato da lista
  // depois de abrir a tela, abaixo) e a rolagem depois que a lista aparece.
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (pendingScroll.current === null || loading) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    // Tenta por alguns quadros: o Next leva a página nova para o topo ao
    // terminar a navegação, e a lista pode ainda estar crescendo.
    let tries = 30;
    const go = () => {
      window.scrollTo({ top: y, behavior: 'instant' });
      if (Math.abs(window.scrollY - y) > 2 && --tries > 0) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });

  function rememberPlace() {
    try {
      sessionStorage.setItem(
        RETURN_KEY,
        JSON.stringify({ y: window.scrollY, search, cat, size } satisfies ReturnState),
      );
    } catch {
      /* sem sessionStorage: volta para o topo, como antes */
    }
  }

  useEffect(() => {
    // O Next guarda esta tela escondida enquanto o produto é editado e
    // refaz os efeitos na volta: cada volta confere de novo onde estava.
    restored.current = false;
    const gate = emptyGate(() => {
      setLoading(false);
      setLoadError(true);
    });
    const stop = onSnapshot(
      query(collection(db, 'products'), orderBy('createdAt', 'desc')),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
        setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Product));
        setLoading(false);
        setLoadError(false);
        if (restored.current) return;
        restored.current = true;
        const back = readReturn();
        if (!back) return;
        pendingScroll.current = back.y;
        setSearch(back.search);
        setCat(back.cat);
        setSize(back.size);
      },
      err => {
        console.error('[painel/produtos] onSnapshot:', err);
        setLoading(false);
        setLoadError(true);
      },
    );
    return () => {
      gate.stop();
      stop();
    };
  }, []);

  async function authedFetch(url: string, init: RequestInit) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada. Atualize a página e entre novamente.');
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error ?? `Erro ao processar (status ${res.status})`);
    }
    return res;
  }

  async function toggleActive(id: string, name: string, active: boolean) {
    setErrorMsg('');
    setBusy({ id, action: 'visivel' });
    try {
      await authedFetch(`/api/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !active }),
      });
      setToast(active ? `"${name}" saiu da loja. Continua aqui no painel.` : `"${name}" voltou a aparecer na loja.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível alterar a visibilidade. Tente novamente.');
    } finally {
      setBusy(null);
    }
  }

  // Mesmo diálogo de Cupons/Avaliações (antes era uma confirmação inline
  // de 22px de altura, só aqui).
  async function deleteProduct(id: string, name: string) {
    const { confirmed } = await confirmDialog({
      message: `Apagar "${name}"?`,
      detail: 'O produto sai da loja e do painel. Esta ação não tem como desfazer.',
      confirmLabel: 'Apagar produto',
      variant: 'danger',
    });
    if (!confirmed) return;
    setErrorMsg('');
    setBusy({ id, action: 'apagar' });
    try {
      await authedFetch(`/api/products/${id}`, { method: 'DELETE' });
      setToast(`"${name}" foi apagado.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível apagar o produto. Tente novamente.');
    } finally {
      setBusy(null);
    }
  }

  const term = stripAccents(search.trim());
  const filtered = products.filter(
    p => stripAccents(p.name).includes(term) && (!cat || p.category === cat) && (!size || sizeOf(p) === size),
  );
  // Tamanhos que existem no catálogo, na ordem do cadastro.
  const sizesInUse = SIZES.filter(s => products.some(p => sizeOf(p) === s));
  const selectedProducts = products.filter(p => selected.has(p.id));
  const allFilteredSelected = filtered.length > 0 && filtered.every(p => selected.has(p.id));
  const hasFilter = !!(cat || size || term);
  function clearFilters() {
    setSearch('');
    setCat('');
    setSize('');
  }

  function toggle(id: string) {
    setSelected(cur => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAllFiltered() {
    setSelected(cur => {
      const next = new Set(cur);
      for (const p of filtered) {
        if (allFilteredSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl">
        <PanelErrorState />
      </div>
    );
  }

  if (loading) return <ProductsSkeleton />;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Produtos</h1>
        <p className="mt-1 text-[15px] text-mid sm:text-[14px]">
          Todos os seus produtos. Os que estão <strong className="font-semibold text-ink">na loja</strong> aparecem no
          site; toque em Editar para mudar foto, preço ou nome.
        </p>
      </div>

      {draftName !== null && (
        <Link
          href="/painel/produtos/novo?continuar=1"
          className="border mb-4 flex items-center justify-between gap-3 rounded-xl border-clay/30 bg-clay/5 px-4 py-3 transition-colors hover:bg-clay/10"
        >
          <span className="min-w-0 text-[15px] text-ink sm:text-[13px]">
            Você tem um cadastro pela metade
            {draftName ? (
              <>
                : <strong className="font-semibold">{draftName}</strong>
              </>
            ) : (
              ''
            )}
          </span>
          <span className="shrink-0 text-[15px] font-semibold text-clay sm:text-[13px]">Continuar</span>
        </Link>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="border mb-4 flex items-center gap-2 rounded-lg border-red-200 bg-red-50 py-1 pr-1 pl-4 text-[15px] font-semibold text-red-700 motion-safe:animate-fade-down sm:text-[12px]"
        >
          <IconAlert size={12} className="shrink-0" /> <span className="min-w-0 flex-1 py-2">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="min-h-12 shrink-0 rounded-lg px-3 font-medium text-red-700 opacity-80 hover:bg-black/5 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="border mb-4 flex items-center justify-between gap-3 rounded-lg border-emerald-200 bg-emerald-50 py-1 pr-1 pl-4 text-[15px] font-semibold text-emerald-800 motion-safe:animate-fade-down sm:text-[12.5px]"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice('')}
            className="min-h-12 shrink-0 rounded-lg px-3 text-[15px] font-medium text-emerald-800/70 hover:bg-black/5 hover:text-emerald-900 sm:text-[12px]"
          >
            Fechar
          </button>
        </div>
      )}

      <div className="mb-3 flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <IconSearch
            size={14}
            strokeLinejoin="miter"
            className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <input
            ref={searchRef}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar pelo nome"
            aria-label="Buscar produto"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="border border-mist bg-paper peer w-full rounded-xl py-2.5 pr-3 pl-9 text-[15px] focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-sm"
          />
          <ShortcutHint />
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3 sm:flex">
          <Link
            href="/painel/produtos/novo"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-ink px-5 py-2.5 text-[15px] font-semibold tracking-normal whitespace-nowrap text-paper normal-case transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] sm:text-[14px]"
          >
            + Novo produto
          </Link>
          <Link
            href="/painel/produtos/importar-csv"
            className="border border-mist inline-flex min-h-12 items-center justify-center rounded-xl px-4 py-2.5 text-[15px] font-semibold tracking-normal whitespace-nowrap text-ink normal-case transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] sm:text-[14px]"
          >
            Importar planilha
          </Link>
        </div>
      </div>

      {/* Filtros por categoria e tamanho: servem também para selecionar de uma vez. */}
      <ProductFilters
        cat={cat}
        setCat={setCat}
        size={size}
        setSize={setSize}
        sizesInUse={sizesInUse}
        filteredCount={filtered.length}
        allFilteredSelected={allFilteredSelected}
        toggleAllFiltered={toggleAllFiltered}
        hasFilter={hasFilter}
      />

      {filtered.length === 0 ? (
        <ProductsEmpty hasProducts={products.length > 0} searching={!!term} onClear={clearFilters} />
      ) : (
        <div className="bg-paper border border-mist overflow-hidden rounded-xl">
          {/* Header */}
          <div className="border-mist hidden grid-cols-[20px_44px_minmax(0,1fr)_96px_88px_88px_auto] gap-4 border-b bg-warm px-4 py-3 lg:grid">
            <span aria-hidden="true" />
            <span className="text-sm font-bold text-faint sm:text-[12px]" />
            <span className="text-sm font-bold text-faint sm:text-[12px]">Produto</span>
            <span className="text-sm font-bold text-faint sm:text-[12px]">Categoria</span>
            <span className="text-right text-sm font-bold text-faint sm:text-[12px]">Preço</span>
            <span className="text-center text-sm font-bold text-faint sm:text-[12px]">Visível</span>
            <span className="text-right text-sm font-bold text-faint sm:text-[12px]">Ações</span>
          </div>
          {filtered.map((p, idx) => (
            <ProductRow
              key={p.id}
              p={p}
              last={idx === filtered.length - 1}
              selected={selected.has(p.id)}
              busyAction={busy?.id === p.id ? busy.action : null}
              stock={stock}
              onToggle={() => toggle(p.id)}
              onToggleActive={() => toggleActive(p.id, p.name, p.active)}
              onDelete={() => deleteProduct(p.id, p.name)}
              rememberPlace={rememberPlace}
            />
          ))}
        </div>
      )}

      <p className={`mt-3 text-[15px] text-faint sm:text-[12px] ${selected.size ? 'mb-24' : ''}`}>
        {filtered.length} produto{filtered.length !== 1 ? 's' : ''}
      </p>

      {/* Barra das alterações em massa, enquanto houver produto marcado. */}
      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          canEdit={!!rule}
          onClear={() => setSelected(new Set())}
          onEdit={() => {
            setNotice('');
            setBulkOpen(true);
          }}
        />
      )}

      <PanelToast msg={toast} onDone={() => setToast('')} />

      {bulkOpen && rule && (
        <BulkEditModal
          products={selectedProducts}
          rule={rule}
          onClose={() => setBulkOpen(false)}
          onDone={msg => {
            setNotice(msg);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}
