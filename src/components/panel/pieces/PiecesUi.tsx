'use client';
import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { IconAlert, IconCheck, IconImage, IconSearch, IconX } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { SegmentPill } from '@/components/ui/SegmentPill';
import { Thumb } from '@/components/ui/Thumb';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { db } from '@/lib/firebase/db';
import { readableCode, type Piece } from '@/lib/inventory/pieceCodes';
import { plural } from '@/lib/shared/plural';
import { foldText } from '@/lib/shared/text';

/** Primeira foto de cada produto, buscada uma vez por aba aberta. */
const photoCache = new Map<string, Promise<string>>();
function fetchPhoto(productId: string): Promise<string> {
  let p = photoCache.get(productId);
  if (!p) {
    p = getDoc(doc(db, 'products', productId))
      .then(d => (d.exists() ? ((d.data().images as string[] | undefined)?.[0] ?? '') : ''))
      .catch(() => '');
    photoCache.set(productId, p);
  }
  return p;
}

/**
 * Miniatura da foto do produto. Tocar abre a foto grande: estampas
 * diferentes têm o mesmo nome, e só a foto mostra qual é qual.
 */
export function ProductPhoto({
  productId,
  src,
  nome,
  detalhe,
  tamanho = 'md',
}: {
  productId?: string;
  src?: string;
  nome: string;
  detalhe?: string;
  tamanho?: 'md' | 'lg';
}) {
  const [fetched, setFetched] = useState<{ id: string; url: string } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (src !== undefined || !productId) return;
    let vivo = true;
    fetchPhoto(productId).then(url => {
      if (vivo) setFetched({ id: productId, url });
    });
    return () => {
      vivo = false;
    };
  }, [productId, src]);
  const url = src ?? (fetched && fetched.id === productId ? fetched.url : '');
  const box = tamanho === 'lg' ? 'h-20 w-20' : 'h-14 w-14';

  if (!url) {
    return (
      <span className={`${box} flex shrink-0 items-center justify-center rounded-xl bg-warm text-faint`}>
        <IconImage size={20} />
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setZoomed(true)}
        aria-label={`Ampliar a foto: ${nome}`}
        className={`${box} relative shrink-0 overflow-hidden rounded-xl bg-warm ring-1 ring-mist transition-transform active:scale-95`}
      >
        <Thumb src={url} sizes={tamanho === 'lg' ? '80px' : '56px'} />
      </button>
      {zoomed && (
        <Overlay onClose={() => setZoomed(false)} label={`Foto: ${nome}`} className="w-full max-w-md">
          {closeDialog => (
            <div className="bg-paper overflow-hidden rounded-3xl shadow-2xl">
              <div className="relative aspect-[4/3] w-full bg-warm">
                <Thumb src={url} alt={nome} sizes="(max-width: 480px) 100vw, 448px" className="object-contain" />
              </div>
              <div className="flex flex-col gap-4 p-5">
                <div>
                  <p className="text-[18px] leading-tight font-semibold text-ink">{nome}</p>
                  {detalhe && <p className="mt-1 text-[15px] text-mid">{detalhe}</p>}
                </div>
                <button
                  type="button"
                  onClick={closeDialog}
                  className="h-14 rounded-full bg-ink text-[16px] font-semibold text-paper active:scale-[.98]"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </Overlay>
      )}
    </>
  );
}

/** "Casal · Malha · Branco" em tamanho ("Casal") e o resto ("Malha · Branco"). */
export function variantParts(variant: string): { tamanho: string; resto: string } {
  const [size = '', ...rest] = variant.split(' · ');
  return { tamanho: size, resto: rest.join(' · ') };
}

/** O tamanho num selo preto, como na etiqueta impressa. */
export function SizeBadge({ tamanho, claro = false }: { tamanho: string; claro?: boolean }) {
  if (!tamanho) return null;
  return (
    <span
      className={`inline-flex h-7 shrink-0 items-center rounded-md px-2 text-[13px] font-extrabold uppercase sm:text-[12px] ${claro ? 'bg-paper text-ink' : 'bg-ink text-paper'}`}
    >
      {tamanho}
    </span>
  );
}

/** Uma peça na lista: selo do tamanho, produto, resto da variação e o código. */
export function PieceRow({
  peca,
  detalhe,
  acao,
  className = '',
}: {
  peca: Pick<Piece, 'codigo' | 'produto' | 'variacao' | 'productId'>;
  detalhe?: string;
  acao?: { rotulo: string; onClick: () => void };
  className?: string;
}) {
  const { tamanho, resto } = variantParts(peca.variacao);
  return (
    <li className={`flex items-center gap-3 py-3 ${className}`}>
      <ProductPhoto productId={peca.productId} nome={peca.produto} detalhe={peca.variacao} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15.5px] leading-tight font-semibold text-ink">{peca.produto}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[15px] text-mid sm:text-[13.5px]">
          <SizeBadge tamanho={tamanho} />
          {resto}
        </p>
        <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
          <span className="font-mono tracking-wide">{readableCode(peca.codigo)}</span>
          {detalhe ? ` · ${detalhe}` : ''}
        </p>
      </div>
      {acao && (
        <button
          type="button"
          onClick={acao.onClick}
          aria-label={acao.rotulo}
          className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink"
        >
          <IconX size={20} />
        </button>
      )}
    </li>
  );
}

/** Aviso do resultado de uma leitura ou ação, com ícone. */
export function Notice({ tipo, texto }: { tipo: 'ok' | 'erro'; texto: string }) {
  const ok = tipo === 'ok';
  return (
    <p
      role="status"
      className={`leitor-pop flex items-center gap-3 rounded-2xl px-4 py-3.5 text-[15.5px] leading-snug font-semibold ${ok ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'}`}
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white ${ok ? 'bg-emerald-600' : 'bg-red-600'}`}
      >
        {ok ? <IconCheck size={14} /> : <IconAlert size={14} />}
      </span>
      <span>{texto}</span>
    </p>
  );
}

/** Escolha entre poucas opções, em pílulas (no lugar de um select). */
export function Pills<T extends string>({
  rotulo,
  opcoes,
  valor,
  onChange,
}: {
  rotulo: string;
  opcoes: ReadonlyArray<{ valor: T; nome: string }>;
  valor: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="relative flex rounded-full bg-warm p-1">
      <SegmentPill
        index={opcoes.findIndex(o => o.valor === valor)}
        count={opcoes.length}
        inset={4}
        className="bg-paper rounded-full shadow-sm"
      />
      {opcoes.map(o => (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={valor === o.valor}
          onClick={() => onChange(o.valor)}
          className={`relative h-12 flex-1 rounded-full text-[15.5px] font-semibold transition-colors ${valor === o.valor ? 'text-ink' : 'text-mid hover:text-ink'}`}
        >
          {o.nome}
        </button>
      ))}
    </div>
  );
}

/** Variação do estoque como as telas de etiqueta usam. */
export interface VariantItem {
  id: string;
  productId: string;
  productName?: string;
  productImage?: string;
  quantity?: number;
  variant: { size: string; fabric: string; color: string; colorName?: string };
}

/** Uma variação com foto, nome, selo do tamanho e quantas peças há. */
export function VariantCard({
  item,
  ativo = false,
  onEscolher,
}: {
  item: VariantItem;
  ativo?: boolean;
  onEscolher?: () => void;
}) {
  const displayName = item.productName ?? item.productId;
  const variant = variantLabel(item.variant);
  const { tamanho, resto } = variantParts(variant);
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border-2 p-2.5 transition-[background-color,border-color] ${ativo ? 'border-ink bg-warm' : 'border-mist bg-paper'}`}
    >
      <ProductPhoto src={item.productImage ?? ''} nome={displayName} detalhe={variant} tamanho="lg" />
      <button
        type="button"
        onClick={onEscolher}
        disabled={!onEscolher}
        aria-pressed={ativo}
        className="flex min-w-0 flex-1 flex-col items-start gap-1.5 self-stretch py-1 text-left disabled:cursor-default"
      >
        <span className="line-clamp-2 text-[15.5px] leading-tight font-semibold text-ink">{displayName}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[15px] text-mid sm:text-[13.5px]">
          <SizeBadge tamanho={tamanho} />
          {resto}
        </span>
        {item.quantity !== undefined && (
          <span className="tabular-nums text-[15px] text-faint sm:text-[13px]">
            {plural(item.quantity, 'peça no estoque', 'peças no estoque')}
          </span>
        )}
      </button>
      {ativo && (
        <span className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper">
          <IconCheck size={16} />
        </span>
      )}
    </div>
  );
}

/**
 * Escolha de uma variação numa folha que sobe de baixo: busca pelo nome e
 * uma grade de fotos grandes. Estampas diferentes têm o mesmo nome, então
 * quem decide é a foto.
 */
export function ChooseVariant({
  itens,
  titulo,
  onEscolher,
  onFechar,
}: {
  itens: VariantItem[];
  titulo: string;
  onEscolher: (id: string) => void;
  onFechar: () => void;
}) {
  const [search, setSearch] = useState('');
  const q = foldText(search.trim());
  const list = q ? itens.filter(i => foldText(`${i.productName ?? ''} ${variantLabel(i.variant)}`).includes(q)) : itens;
  return (
    <Overlay
      onClose={onFechar}
      variant="sheet"
      label={titulo}
      className="bg-paper flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:mb-4 sm:rounded-3xl"
    >
      {closeDialog => (
        <>
          <div className="border-mist flex flex-col gap-3 border-b px-4 pt-3 pb-4">
            <span aria-hidden="true" className="mx-auto h-1.5 w-12 rounded-full bg-mist sm:hidden" />
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-[22px] leading-tight text-ink">{titulo}</h2>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Fechar"
                className="-mr-1 flex h-12 w-12 items-center justify-center rounded-full text-mid hover:bg-warm hover:text-ink"
              >
                <IconX size={22} />
              </button>
            </div>
            <div className="relative">
              <IconSearch
                size={20}
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint"
              />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Procurar pelo nome"
                type="search"
                aria-label="Procurar pelo nome"
                className="border border-mist h-14 w-full rounded-2xl bg-warm/60 pr-4 pl-12 text-[16px] text-ink placeholder:text-faint focus:border-ink focus:bg-paper focus:outline-none"
              />
            </div>
          </div>
          <div className="overflow-y-auto overscroll-contain p-3">
            {list.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {list.map(i => {
                  const displayName = i.productName ?? i.productId;
                  const { tamanho, resto } = variantParts(variantLabel(i.variant));
                  return (
                    <li key={i.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onEscolher(i.id);
                          closeDialog();
                        }}
                        className="border-mist bg-paper group flex h-full w-full flex-col overflow-hidden rounded-2xl border-2 text-left transition-[border-color,scale] hover:border-ink active:scale-[.98]"
                      >
                        <span className="relative block aspect-square w-full bg-warm">
                          {i.productImage ? (
                            <Thumb src={i.productImage} alt="" sizes="(max-width: 640px) 50vw, 220px" />
                          ) : (
                            <span className="absolute inset-0 flex items-center justify-center text-faint">
                              <IconImage size={28} />
                            </span>
                          )}
                          <span className="absolute top-2 left-2">
                            <SizeBadge tamanho={tamanho} claro />
                          </span>
                        </span>
                        <span className="flex flex-1 flex-col gap-1 p-2.5">
                          <span className="line-clamp-2 text-[15px] leading-tight font-semibold text-ink sm:text-[14.5px]">
                            {displayName}
                          </span>
                          {resto && <span className="line-clamp-1 text-[15px] text-mid sm:text-[13px]">{resto}</span>}
                          {i.quantity !== undefined && (
                            <span className="tabular-nums mt-auto pt-1 text-[13px] text-faint sm:text-[12.5px]">
                              {plural(i.quantity, 'peça', 'peças')}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-1 py-10 text-center text-[15px] text-faint">Nenhuma peça com esse nome.</p>
            )}
          </div>
        </>
      )}
    </Overlay>
  );
}
