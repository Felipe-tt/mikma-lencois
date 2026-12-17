'use client';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconAlert, IconSearch, IconProducts } from '@/components/ui/Icon';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { collection, query, orderBy, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import type { Product } from '@/types';
import { formatCurrency } from '@/lib/utils/format';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { readDraftName } from '@/lib/productDraft';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { CATEGORIES, SIZES, SIZE_LABEL } from '@/lib/productOptions';
import { siteRuleFrom, type SitePriceRule } from '@/lib/sitePrice';
import { BulkEditModal } from '@/components/seller/BulkEditModal';
import { Checkbox } from '@/components/ui/Checkbox';

// Onde a lista estava ao abrir um produto: na volta do "Editar", a tela
// continua no mesmo ponto (antes voltava para o topo), com a mesma busca.
const RETURN_KEY = 'painel-produtos-volta';
type ReturnState = { y: number; search: string; cat: string; size: string };

function readReturn(): ReturnState | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const v = raw ? JSON.parse(raw) as Partial<ReturnState> : null;
    return v && typeof v.y === 'number' ? { y: v.y, search: String(v.search ?? ''), cat: String(v.cat ?? ''), size: String(v.size ?? '') } : null;
  } catch { return null; }
}

/** Tamanho do produto (o da primeira variação); fronha avulsa é "unico". */
const sizeOf = (p: Product) => p.variants?.[0]?.size ?? '';
const sizeChipLabel = (s: string) => (s === 'unico' ? 'Fronha' : SIZE_LABEL[s] ?? s);

const chip = (on: boolean) =>
  `border min-h-11 rounded-full px-3.5 text-[12.5px] font-semibold whitespace-nowrap transition-colors ${on ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:bg-warm'}`;

export default function PainelProdutosPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loadError, setLoadError] = useState(false);
  // Cadastro que ficou pela metade neste aparelho (rascunho salvo sozinho).
  const draftName = useClientValue(readDraftName, null);
  const [cat, setCat] = useState('');
  const [size, setSize] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [rule, setRule] = useState<SitePriceRule | null>(null);
  const pendingScroll = useRef<number | null>(null);
  // Peças para vender de cada produto (estoque menos as separadas para pedidos).
  // null até o estoque carregar, para não piscar "sem estoque" na abertura.
  const [stock, setStock] = useState<Record<string, number> | null>(null);

  useEffect(() => onSnapshot(
    collection(db, 'inventory'),
    snap => {
      const total: Record<string, number> = {};
      for (const d of snap.docs) {
        const v = d.data() as { productId?: string; quantity?: number; reserved?: number };
        if (!v.productId) continue;
        total[v.productId] = (total[v.productId] ?? 0) + Math.max(0, (v.quantity ?? 0) - (v.reserved ?? 0));
      }
      setStock(total);
    },
    err => console.error('[painel/produtos] estoque:', err),
  ), []);

  // Regra do preço do site (acréscimo das Configurações), para a prévia da alteração em massa.
  useEffect(() => {
    getDoc(doc(db, 'settings', 'store'))
      .then(snap => setRule(siteRuleFrom(snap.data())))
      .catch(() => setRule(siteRuleFrom(undefined)));
  }, []);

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
      sessionStorage.setItem(RETURN_KEY, JSON.stringify({ y: window.scrollY, search, cat, size } satisfies ReturnState));
    } catch { /* sem sessionStorage: volta para o topo, como antes */ }
  }

  useEffect(() => {
    // O Next guarda esta tela escondida enquanto o produto é editado e
    // refaz os efeitos na volta: cada volta confere de novo onde estava.
    restored.current = false;
    return onSnapshot(
      query(collection(db, 'products'), orderBy('createdAt', 'desc')),
      snap => {
        setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() } as Product))); setLoading(false); setLoadError(false);
        if (restored.current) return;
        restored.current = true;
        const back = readReturn();
        if (!back) return;
        pendingScroll.current = back.y;
        setSearch(back.search); setCat(back.cat); setSize(back.size);
      },
      err => { console.error('[painel/produtos] onSnapshot:', err); setLoading(false); setLoadError(true); }
    );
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

  async function toggleActive(id: string, active: boolean) {
    setErrorMsg(''); setBusyId(id);
    try {
      await authedFetch(`/api/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !active }),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível alterar a visibilidade. Tente novamente.');
    } finally { setBusyId(null); }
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
    setErrorMsg(''); setBusyId(id);
    try {
      await authedFetch(`/api/products/${id}`, { method: 'DELETE' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível apagar o produto. Tente novamente.');
    } finally { setBusyId(null); }
  }

  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase())
    && (!cat || p.category === cat)
    && (!size || sizeOf(p) === size)
  );
  // Tamanhos que existem no catálogo, na ordem do cadastro.
  const sizesInUse = SIZES.filter(s => products.some(p => sizeOf(p) === s));
  const selectedProducts = products.filter(p => selected.has(p.id));
  const allFilteredSelected = filtered.length > 0 && filtered.every(p => selected.has(p.id));

  function toggle(id: string) {
    setSelected(cur => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleAllFiltered() {
    setSelected(cur => {
      const next = new Set(cur);
      for (const p of filtered) {
        if (allFilteredSelected) next.delete(p.id); else next.add(p.id);
      }
      return next;
    });
  }

  if (loadError) return (
    <div className="mx-auto max-w-6xl"><PanelErrorState onRetry={() => window.location.reload()} /></div>
  );

  if (loading) return (
    <div className="flex flex-col gap-2">
      {[1,2,3,4].map(i => <div key={i} className="skeleton border border-mist h-[72px] rounded-xl" />)}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Produtos</h1>
        <p className="mt-1 text-[13px] text-faint">Gerencie os produtos da sua loja. Produtos visíveis aparecem no site para os clientes.</p>
      </div>

      {draftName !== null && (
        <Link
          href="/painel/produtos/novo?continuar=1"
          className="border mb-4 flex items-center justify-between gap-3 rounded-xl border-clay/30 bg-clay/5 px-4 py-3 transition-colors hover:bg-clay/10"
        >
          <span className="min-w-0 text-[13px] text-ink">
            Você tem um cadastro pela metade{draftName ? <>: <strong className="font-semibold">{draftName}</strong></> : ''}
          </span>
          <span className="shrink-0 text-[13px] font-semibold text-clay">Continuar</span>
        </Link>
      )}

      {errorMsg && (
        <div className="border mb-4 flex items-center gap-2 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[12px] font-semibold text-red-700">
          <IconAlert size={12} className="shrink-0" /> {errorMsg}
        </div>
      )}

      {notice && (
        <div role="status" className="border mb-4 flex items-center justify-between gap-3 rounded-lg border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] font-semibold text-emerald-800">
          {notice}
          <button type="button" onClick={() => setNotice('')} className="text-[12px] font-medium text-emerald-800/70 hover:text-emerald-900">Fechar</button>
        </div>
      )}

      <div className="mb-3 flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <svg aria-hidden="true" className="absolute top-1/2 left-3 -translate-y-1/2 text-faint" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Digite o nome do produto..."
            aria-label="Buscar produto"
            type="search"
            className="border border-mist bg-paper w-full rounded-xl py-2.5 pr-3 pl-9 text-sm focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3 sm:flex">
          <Link
            href="/painel/produtos/novo"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-5 py-2.5 text-[14px] font-semibold tracking-normal whitespace-nowrap text-paper normal-case transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97]"
          >
            + Novo produto
          </Link>
          <Link
            href="/painel/produtos/importar-csv"
            className="border border-mist inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2.5 text-[14px] font-semibold tracking-normal whitespace-nowrap text-ink normal-case transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97]"
          >
            Importar planilha
          </Link>
        </div>
      </div>

      {/* Filtros por categoria e tamanho: servem também para selecionar de uma vez. */}
      <div className="mb-4 flex flex-col gap-2">
        <div className="-mx-1 scrollbar-none flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Filtrar por categoria">
          <button type="button" aria-pressed={!cat} onClick={() => setCat('')} className={chip(!cat)}>Todas</button>
          {CATEGORIES.map(c => (
            <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(cat === c ? '' : c)} className={chip(cat === c)}>{c}</button>
          ))}
        </div>
        {sizesInUse.length > 1 && (
          <div className="-mx-1 scrollbar-none flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Filtrar por tamanho">
            <button type="button" aria-pressed={!size} onClick={() => setSize('')} className={chip(!size)}>Todos os tamanhos</button>
            {sizesInUse.map(s => (
              <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(size === s ? '' : s)} className={chip(size === s)}>{sizeChipLabel(s)}</button>
            ))}
          </div>
        )}
        {filtered.length > 0 && (
          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-[12.5px] font-semibold text-mid">
            <Checkbox checked={allFilteredSelected} onChange={toggleAllFiltered} />
            {allFilteredSelected ? 'Desmarcar' : 'Selecionar'} {cat || size || search ? 'os filtrados' : 'todos'} ({filtered.length})
          </label>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="border border-mist bg-paper rounded-xl py-16 text-center">
          {search ? <IconSearch size={36} className="mx-auto mb-3 text-mist" /> : <IconProducts size={36} className="mx-auto mb-3 text-mist" />}
          <p className="text-sm text-faint">{search ? 'Nenhum produto encontrado com esse nome.' : 'Você ainda não cadastrou nenhum produto.'}</p>
          {!search && <p className="mt-2 text-[12px] font-semibold text-clay">Clique em &quot;+ Novo produto&quot; para começar!</p>}
        </div>
      ) : (
        <div className="bg-paper border border-mist overflow-hidden rounded-xl">
          {/* Header */}
          <div className="border-mist hidden grid-cols-[20px_44px_minmax(0,1fr)_96px_88px_88px_auto] gap-4 border-b bg-warm px-4 py-3 lg:grid">
            <span aria-hidden="true" />
            <span className="text-[10px] font-bold tracking-[0.18em] text-faint uppercase"></span>
            <span className="text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Produto</span>
            <span className="text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Categoria</span>
            <span className="text-right text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Preço</span>
            <span className="text-center text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Visível</span>
            <span className="text-right text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Ações</span>
          </div>
          {filtered.map((p, idx) => {
            const isBusy = busyId === p.id;
            return (
              <div
                key={p.id}
                className={`grid grid-cols-[20px_40px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 px-4 py-3 transition-colors hover:bg-warm lg:grid-cols-[20px_44px_minmax(0,1fr)_96px_88px_88px_auto] lg:gap-4 ${selected.has(p.id) ? 'bg-clay/5' : ''} ${idx < filtered.length - 1 ? 'border-mist border-b' : ''}`}
              >
                {/* Área de toque de 44px sem mexer na coluna de 20px. */}
                <label className="-m-3 flex cursor-pointer p-3">
                  <Checkbox checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Selecionar ${p.name}`} />
                </label>
                {/* Thumb */}
                <div className="border border-mist relative h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-warm">
                  {p.images?.[0] ? (
                    <Image src={p.images[0]} alt={p.name} fill className="object-cover" sizes="40px" />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <span className="font-display text-sm text-faint">M</span>
                    </div>
                  )}
                </div>

                {/* Name */}
                <div className="min-w-0">
                  <p className="line-clamp-1 text-sm leading-snug font-medium text-ink">{p.name}</p>
                  <p className="text-[13px] text-faint lg:hidden">{p.category} · <span className="font-semibold text-ink">{formatCurrency(p.price)}</span></p>
                  {stock && (
                    !(p.id in stock)
                      // Produto sem nenhuma linha no estoque (o salvar caiu no
                      // meio): abrir e salvar de novo cria as linhas que faltam.
                      ? <Link href={`/painel/produtos/${p.id}`} title="Abra e salve o produto de novo para criar o estoque" className="text-[12.5px] font-semibold text-amber-800 underline-offset-2 hover:underline dark:text-amber-200">Sem estoque cadastrado</Link>
                      : stock[p.id] > 0
                        ? <p className="text-[12.5px] text-mid"><span className="tabular-nums font-semibold text-ink">{stock[p.id]}</span> em estoque</p>
                        : <p className="text-[12.5px] font-semibold text-red-700 dark:text-red-400">Esgotado</p>
                  )}
                </div>

                {/* Category, desktop */}
                <span className="hidden truncate text-[12px] text-mid lg:block">{p.category}</span>

                {/* Price, desktop */}
                <span className="font-display hidden text-right text-sm text-ink lg:block">{formatCurrency(p.price)}</span>

                {/* Status */}
                <div className="hidden justify-center lg:flex">
                  <button
                    onClick={() => toggleActive(p.id, p.active)}
                    disabled={isBusy}
                    className={`border px-2.5 py-1 text-[10px] font-bold tracking-[0.1em] uppercase transition-colors disabled:cursor-wait disabled:opacity-50 ${ p.active ? 'border-clay-l text-clay hover:bg-clay-l hover:text-paper' : 'border-mist text-faint hover:bg-warm' } rounded-full`}
                  >
                    {isBusy ? '…' : p.active ? 'Visível' : 'Oculto'}
                  </button>
                </div>

                {/* Actions: no celular vão numa segunda linha, senão espremiam
                    o nome do produto até "Len…". */}
                <div className="col-span-3 flex items-center justify-between gap-2 pl-8 lg:col-span-1 lg:justify-end lg:pl-0">
                  {/* Chave, e não etiqueta: antes "Aparece no site" parecia só
                      um aviso e um toque sem querer escondia o produto. */}
                  <label className={`flex min-h-10 items-center gap-2.5 select-none lg:hidden ${isBusy ? 'opacity-50' : 'cursor-pointer'}`}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={p.active}
                      aria-label={`${p.name} aparece na loja`}
                      onClick={() => toggleActive(p.id, p.active)}
                      disabled={isBusy}
                      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150 ${p.active ? 'bg-clay-l' : 'bg-mist'}`}
                    >
                      <span className={`bg-white absolute top-0.5 left-0.5 h-5 w-5 rounded-full shadow-sm transition-transform duration-150 dark:bg-warm ${p.active ? 'translate-x-4' : 'translate-x-0'}`} />
                    </button>
                    <span className={`text-[13px] font-semibold ${p.active ? 'text-ink' : 'text-faint'}`}>{p.active ? 'Na loja' : 'Escondido'}</span>
                  </label>

                  <div className="flex items-center gap-1">
                    <Link
                      href={`/painel/produtos/${p.id}`}
                      onClick={rememberPlace}
                      className="inline-flex min-h-10 items-center rounded-xl px-3 text-[12.5px] font-semibold text-clay transition-colors hover:bg-warm hover:text-clay-d"
                    >
                      Editar
                    </Link>
                    <button
                      onClick={() => deleteProduct(p.id, p.name)}
                      disabled={isBusy}
                      aria-label={`Apagar ${p.name}`}
                      className="inline-flex min-h-10 items-center rounded-xl px-3 text-[12.5px] font-semibold text-faint transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                    >
                      {isBusy ? 'Apagando…' : 'Apagar'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className={`mt-3 text-[11px] text-faint ${selected.size ? 'mb-24' : ''}`}>{filtered.length} produto{filtered.length !== 1 ? 's' : ''}</p>

      {/* Barra das alterações em massa, enquanto houver produto marcado. */}
      {selected.size > 0 && (
        <div className="above-panel-tabbar border-mist fixed right-0 left-0 z-40 border-t bg-paper/95 shadow-modal backdrop-blur-sm lg:left-64 lg:pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
            <p className="text-[13px] font-semibold whitespace-nowrap text-ink">{selected.size} selecionado{selected.size === 1 ? '' : 's'}</p>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={() => setSelected(new Set())} className="min-h-10 rounded-xl px-3 text-[13px] font-medium text-mid hover:bg-warm hover:text-ink">
                Limpar
              </button>
              <button type="button" onClick={() => { setNotice(''); setBulkOpen(true); }} disabled={!rule} className="min-h-10 rounded-xl bg-ink px-4 text-[13px] font-semibold whitespace-nowrap text-paper transition-colors hover:bg-ink/80 disabled:opacity-50">
                {/* No celular só "Alterar": o número já está ao lado. */}
                Alterar<span className="sr-only sm:not-sr-only"> selecionados</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkOpen && rule && (
        <BulkEditModal
          products={selectedProducts}
          rule={rule}
          onClose={() => setBulkOpen(false)}
          onDone={msg => { setNotice(msg); setSelected(new Set()); }}
        />
      )}
    </div>
  );
}
