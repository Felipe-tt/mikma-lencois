'use client';
import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/db';
import { codigoLegivel, type Peca } from '@/lib/pecas';
import { IconAlert, IconCheck, IconImage, IconX } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { Thumb } from '@/components/ui/Thumb';

/** Primeira foto de cada produto, buscada uma vez por aba aberta. */
const fotos = new Map<string, Promise<string>>();
function buscarFoto(productId: string): Promise<string> {
  let p = fotos.get(productId);
  if (!p) {
    p = getDoc(doc(db, 'products', productId))
      .then(d => (d.exists() ? ((d.data().images as string[] | undefined)?.[0] ?? '') : ''))
      .catch(() => '');
    fotos.set(productId, p);
  }
  return p;
}

/**
 * Miniatura da foto do produto. Tocar abre a foto grande: estampas
 * diferentes têm o mesmo nome, e só a foto mostra qual é qual.
 */
export function FotoProduto({ productId, src, nome, detalhe, tamanho = 'md' }: {
  productId?: string; src?: string; nome: string; detalhe?: string; tamanho?: 'md' | 'lg'
}) {
  const [buscada, setBuscada] = useState<{ id: string; url: string } | null>(null);
  const [aberta, setAberta] = useState(false);
  useEffect(() => {
    if (src !== undefined || !productId) return;
    let vivo = true;
    buscarFoto(productId).then(url => { if (vivo) setBuscada({ id: productId, url }); });
    return () => { vivo = false; };
  }, [productId, src]);
  const url = src ?? (buscada && buscada.id === productId ? buscada.url : '');
  const caixa = tamanho === 'lg' ? 'h-20 w-20' : 'h-14 w-14';

  if (!url) {
    return (
      <span className={`${caixa} flex shrink-0 items-center justify-center rounded-xl bg-warm text-faint`}>
        <IconImage size={20} />
      </span>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} aria-label={`Ampliar a foto: ${nome}`}
        className={`${caixa} relative shrink-0 overflow-hidden rounded-xl bg-warm ring-1 ring-mist transition-transform active:scale-95`}>
        <Thumb src={url} sizes={tamanho === 'lg' ? '80px' : '56px'} />
      </button>
      {aberta && (
        <Overlay onClose={() => setAberta(false)} label={`Foto: ${nome}`} className="w-full max-w-md">
          {fechar => (
            <div className="bg-paper overflow-hidden rounded-3xl shadow-2xl">
              <div className="relative aspect-[4/3] w-full bg-warm">
                <Thumb src={url} alt={nome} sizes="(max-width: 480px) 100vw, 448px" className="object-contain" />
              </div>
              <div className="flex flex-col gap-4 p-5">
                <div>
                  <p className="text-[18px] leading-tight font-semibold text-ink">{nome}</p>
                  {detalhe && <p className="mt-1 text-[15px] text-mid">{detalhe}</p>}
                </div>
                <button type="button" onClick={fechar}
                  className="h-14 rounded-full bg-ink text-[16px] font-semibold text-paper active:scale-[.98]">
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
export function partesVariacao(variacao: string): { tamanho: string; resto: string } {
  const [tamanho = '', ...resto] = variacao.split(' · ');
  return { tamanho, resto: resto.join(' · ') };
}

/** O tamanho num selo preto, como na etiqueta impressa. */
export function SeloTamanho({ tamanho, claro = false }: { tamanho: string; claro?: boolean }) {
  if (!tamanho) return null;
  return (
    <span className={`inline-flex h-7 shrink-0 items-center rounded-md px-2 text-[11.5px] font-extrabold tracking-wider uppercase ${claro ? 'bg-paper text-ink' : 'bg-ink text-paper'}`}>
      {tamanho}
    </span>
  );
}

/** Uma peça na lista: selo do tamanho, produto, resto da variação e o código. */
export function LinhaPeca({ peca, detalhe, acao }: { peca: Pick<Peca, 'codigo' | 'produto' | 'variacao' | 'productId'>; detalhe?: string; acao?: { rotulo: string; onClick: () => void } }) {
  const { tamanho, resto } = partesVariacao(peca.variacao);
  return (
    <li className="flex items-center gap-3 py-3">
      <FotoProduto productId={peca.productId} nome={peca.produto} detalhe={peca.variacao} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15.5px] leading-tight font-semibold text-ink">{peca.produto}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13.5px] text-mid">
          <SeloTamanho tamanho={tamanho} />{resto}
        </p>
        <p className="mt-1 text-[13px] text-faint">
          <span className="font-mono tracking-wide">{codigoLegivel(peca.codigo)}</span>{detalhe ? ` · ${detalhe}` : ''}
        </p>
      </div>
      {acao && (
        <button type="button" onClick={acao.onClick} aria-label={acao.rotulo}
          className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink">
          <IconX size={20} />
        </button>
      )}
    </li>
  );
}

/** Aviso do resultado de uma leitura ou ação, com ícone. */
export function Aviso({ tipo, texto }: { tipo: 'ok' | 'erro'; texto: string }) {
  const ok = tipo === 'ok';
  return (
    <p role="status" className={`leitor-pop flex items-center gap-3 rounded-2xl px-4 py-3.5 text-[15.5px] leading-snug font-semibold ${ok ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'}`}>
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white ${ok ? 'bg-emerald-600' : 'bg-red-600'}`}>
        {ok ? <IconCheck size={14} /> : <IconAlert size={14} />}
      </span>
      <span>{texto}</span>
    </p>
  );
}

/** Escolha entre poucas opções, em pílulas (no lugar de um select). */
export function Pilulas<T extends string>({ rotulo, opcoes, valor, onChange }: {
  rotulo: string
  opcoes: ReadonlyArray<{ valor: T; nome: string }>
  valor: T
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex rounded-full bg-warm p-1">
      {opcoes.map(o => (
        <button key={o.valor} type="button" role="radio" aria-checked={valor === o.valor} onClick={() => onChange(o.valor)}
          className={`h-12 flex-1 rounded-full text-[15.5px] font-semibold transition-all ${valor === o.valor ? 'bg-paper text-ink shadow-sm' : 'text-mid hover:text-ink'}`}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}
