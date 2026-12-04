'use client';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconAlert, IconSearch, IconProducts } from '@/components/ui/Icon';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import type { Product } from '@/types';
import { formatCurrency } from '@/lib/utils/format';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { readDraftName } from '@/lib/productDraft';
import { useClientValue } from '@/lib/hooks/useClientOnly';

export default function PainelProdutosPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loadError, setLoadError] = useState(false);
  // Cadastro que ficou pela metade neste aparelho (rascunho salvo sozinho).
  const draftName = useClientValue(readDraftName, null);

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'products'), orderBy('createdAt', 'desc')),
      snap => { setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() } as Product))); setLoading(false); setLoadError(false); },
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
  );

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

      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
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

      {filtered.length === 0 ? (
        <div className="border border-mist bg-paper rounded-xl py-16 text-center">
          {search ? <IconSearch size={36} className="mx-auto mb-3 text-mist" /> : <IconProducts size={36} className="mx-auto mb-3 text-mist" />}
          <p className="text-sm text-faint">{search ? 'Nenhum produto encontrado com esse nome.' : 'Você ainda não cadastrou nenhum produto.'}</p>
          {!search && <p className="mt-2 text-[12px] font-semibold text-clay">Clique em &quot;+ Novo produto&quot; para começar!</p>}
        </div>
      ) : (
        <div className="bg-paper border border-mist overflow-x-auto rounded-xl">
          {/* Header */}
          <div className="border-mist hidden min-w-[700px] grid-cols-[56px_minmax(160px,1fr)_100px_90px_90px_120px] gap-4 border-b bg-warm px-4 py-3 sm:grid">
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
                className={`grid grid-cols-[40px_1fr] items-center gap-x-3 gap-y-2.5 px-4 py-3 transition-colors hover:bg-warm sm:min-w-[700px] sm:grid-cols-[56px_minmax(160px,1fr)_100px_90px_90px_120px] sm:gap-4 ${idx < filtered.length - 1 ? 'border-mist border-b' : ''}`}
              >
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
                  <p className="text-[13px] text-faint sm:hidden">{p.category} · <span className="font-semibold text-ink">{formatCurrency(p.price)}</span></p>
                </div>

                {/* Category, desktop */}
                <span className="hidden truncate text-[12px] text-mid sm:block">{p.category}</span>

                {/* Price, desktop */}
                <span className="font-display hidden text-right text-sm text-ink sm:block">{formatCurrency(p.price)}</span>

                {/* Status */}
                <div className="hidden justify-center sm:flex">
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
                <div className="col-span-2 flex items-center justify-between gap-3 pl-[52px] sm:col-span-1 sm:justify-end sm:pl-0">
                  <button
                    onClick={() => toggleActive(p.id, p.active)}
                    disabled={isBusy}
                    aria-pressed={p.active}
                    className={`border min-h-10 px-3.5 text-[13px] font-semibold tracking-normal whitespace-nowrap normal-case transition-colors disabled:opacity-50 sm:hidden ${ p.active ? 'border-clay-l text-clay' : 'border-mist text-faint' } rounded-full`}
                  >
                    {isBusy ? '…' : p.active ? 'Aparece no site' : 'Escondido'}
                  </button>

                  <div className="flex items-center gap-1">
                    <Link
                      href={`/painel/produtos/${p.id}`}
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

      <p className="mt-3 text-[11px] text-faint">{filtered.length} produto{filtered.length !== 1 ? 's' : ''}</p>
    </div>
  );
}
