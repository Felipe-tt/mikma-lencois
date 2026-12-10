'use client';
import { codigoLegivel, type Peca } from '@/lib/pecas';
import { IconAlert, IconCheck, IconX } from '@/components/ui/Icon';

/** "Casal · Malha · Branco" em tamanho ("Casal") e o resto ("Malha · Branco"). */
export function partesVariacao(variacao: string): { tamanho: string; resto: string } {
  const [tamanho = '', ...resto] = variacao.split(' · ');
  return { tamanho, resto: resto.join(' · ') };
}

/** O tamanho num selo preto, como na etiqueta impressa. */
export function SeloTamanho({ tamanho, claro = false }: { tamanho: string; claro?: boolean }) {
  if (!tamanho) return null;
  return (
    <span className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[10.5px] font-extrabold tracking-wider uppercase ${claro ? 'bg-paper text-ink' : 'bg-ink text-paper'}`}>
      {tamanho}
    </span>
  );
}

/** Uma peça na lista: selo do tamanho, produto, resto da variação e o código. */
export function LinhaPeca({ peca, detalhe, acao }: { peca: Pick<Peca, 'codigo' | 'produto' | 'variacao'>; detalhe?: string; acao?: { rotulo: string; onClick: () => void } }) {
  const { tamanho, resto } = partesVariacao(peca.variacao);
  return (
    <li className="flex items-center gap-3 py-3">
      <SeloTamanho tamanho={tamanho} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[14px] leading-tight font-semibold text-ink">{peca.produto}</p>
        <p className="mt-0.5 truncate text-[12px] text-faint">
          {resto && <>{resto} · </>}<span className="font-mono tracking-wide">{codigoLegivel(peca.codigo)}</span>{detalhe ? ` · ${detalhe}` : ''}
        </p>
      </div>
      {acao && (
        <button type="button" onClick={acao.onClick} aria-label={acao.rotulo}
          className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink">
          <IconX size={16} />
        </button>
      )}
    </li>
  );
}

/** Aviso do resultado de uma leitura ou ação, com ícone. */
export function Aviso({ tipo, texto }: { tipo: 'ok' | 'erro'; texto: string }) {
  const ok = tipo === 'ok';
  return (
    <p role="status" className={`leitor-pop flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[13.5px] leading-snug font-medium ${ok ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'}`}>
      <span className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white ${ok ? 'bg-emerald-600' : 'bg-red-600'}`}>
        {ok ? <IconCheck size={12} /> : <IconAlert size={12} />}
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
          className={`h-10 flex-1 rounded-full text-[13px] font-semibold transition-all ${valor === o.valor ? 'bg-paper text-ink shadow-sm' : 'text-mid hover:text-ink'}`}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}
