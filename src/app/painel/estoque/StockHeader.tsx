import Link from 'next/link';

import { IconListCheck, IconEdit, IconImage, IconClock, IconX, IconCamera } from '@/components/ui/Icon';

import type { StockModel } from './stockModel';

// Título, as abas de visão e os atalhos do leitor e do histórico.
export function StockHeader({ f }: { f: StockModel }) {
  const { mode, principal, subview, setSubview, exitCountMode, enterCountMode } = f;
  return (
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
  );
}
