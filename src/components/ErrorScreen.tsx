'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useSyncExternalStore, useTransition } from 'react';

import { isChunkError, reloadOnce, reloadIfStale } from '@/lib/platform/chunkErrorReload';
import { reportError } from '@/lib/platform/errorQueue';

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

// O miolo da tela de erro: usado pelo global-error (que troca o site
// inteiro) e pelos error.tsx da loja e do painel (que mantêm o cabeçalho e
// o menu, então a pessoa ainda navega pelo resto do site).
//
// Sem internet, a tela diz isso (e não "algo deu errado", que soa como
// defeito da loja) e tenta de novo sozinha quando a conexão volta.
// "Tentar de novo" pede a página ao servidor outra vez (router.refresh):
// só o reset() redesenhava com os mesmos dados e o erro voltava igual,
// sem a pessoa ver que o toque tinha feito alguma coisa. Enquanto busca,
// o botão mostra "Tentando…".
export function ErrorScreen({
  error,
  reset,
  className = 'min-h-screen',
  painel = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  className?: string;
  /** No painel quem lê é a própria loja: nada de "fale com a loja", e a volta é para o Início do painel. */
  painel?: boolean;
}) {
  const isChunk = isChunkError(error?.message);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const router = useRouter();
  const [trying, startTrying] = useTransition();
  function retry() {
    startTrying(() => {
      router.refresh();
      reset();
    });
  }

  useEffect(() => {
    reportError(error);
  }, [error]);

  useEffect(() => {
    // Recarregar sem internet trocava a tela pela página de erro do navegador.
    if (!navigator.onLine) return;
    // Erro de chunk desatualizado (pós-deploy): reset() re-renderiza com os
    // mesmos .js já quebrados, então precisa de um reload de verdade. Ver
    // src/lib/platform/chunkErrorReload.ts.
    if (isChunk) reloadOnce();
    else reloadIfStale();
  }, [error, isChunk]);

  // A conexão voltou: tenta de novo uma vez, sem esperar o toque.
  useEffect(() => {
    const back = () => {
      if (isChunk) reloadOnce();
      else {
        startTrying(() => {
          router.refresh();
          reset();
        });
      }
    };
    window.addEventListener('online', back, { once: true });
    return () => window.removeEventListener('online', back);
  }, [isChunk, router, reset]);

  const linkCls =
    'relative border-b border-mist-d pb-px text-[13px] text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:border-ink hover:text-ink';
  const title = 'font-display mb-6 text-[clamp(3rem,10vw,6rem)] leading-none font-normal tracking-[-0.02em] text-ink';

  return (
    <div className={`${className} bg-paper flex flex-col items-center justify-center px-6 py-16 text-center`}>
      {!online ? (
        <div role="status" className="contents">
          <h1 className={title}>Sem internet</h1>
          <p className="max-w-[36ch] text-[15px] leading-relaxed text-mid">
            A conexão caiu. Assim que ela voltar, a página carrega de novo sozinha.
          </p>
        </div>
      ) : isChunk ? (
        <>
          <h1 className={title}>Só um instante</h1>
          <p className="max-w-[36ch] text-[15px] leading-relaxed text-mid">
            O site foi atualizado. Recarregando a página…
          </p>
        </>
      ) : (
        <>
          <h1 className={title}>Algo deu errado</h1>
          <p className="mb-10 max-w-[36ch] text-[15px] leading-relaxed text-mid">
            {painel
              ? 'O erro já foi registrado. Toque em Tentar de novo. Se continuar, volte ao Início e abra a tela outra vez.'
              : 'Já fomos avisados do erro. Tente de novo e, se continuar, fale com a loja.'}
          </p>
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <button
              type="button"
              onClick={retry}
              disabled={trying}
              aria-busy={trying || undefined}
              className="btn-primary px-8 py-3.5 text-[13px]"
            >
              {/* Os dois textos no mesmo lugar: o botão não muda de largura. */}
              <span className="grid">
                <span className={`col-start-1 row-start-1 ${trying ? 'invisible' : ''}`}>Tentar de novo</span>
                <span
                  aria-hidden={!trying}
                  className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${trying ? '' : 'invisible'}`}
                >
                  <span className="spinner" aria-hidden="true" />
                  Tentando…
                </span>
              </span>
            </button>
            <Link href={painel ? '/painel' : '/'} className={linkCls}>
              {painel ? 'Voltar ao Início do painel' : 'Voltar ao início'}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
