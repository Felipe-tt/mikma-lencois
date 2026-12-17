'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { reportError } from '@/lib/errorQueue';
import { isChunkError, reloadOnce, reloadIfStale } from '@/lib/chunkErrorReload';

// O miolo da tela de erro: usado pelo global-error (que troca o site
// inteiro) e pelos error.tsx da loja e do painel (que mantêm o cabeçalho e
// o menu, então a pessoa ainda navega pelo resto do site).
export function ErrorScreen({
  error,
  reset,
  className = 'min-h-screen',
}: {
  error: Error & { digest?: string };
  reset: () => void;
  className?: string;
}) {
  const isChunk = isChunkError(error?.message);

  useEffect(() => {
    reportError(error);
    // Erro de chunk desatualizado (pós-deploy): reset() re-renderiza com os
    // mesmos .js já quebrados, então precisa de um reload de verdade. Ver
    // src/lib/chunkErrorReload.ts.
    if (isChunk) reloadOnce();
    else reloadIfStale();
  }, [error, isChunk]);

  return (
    <div className={`${className} bg-paper flex flex-col items-center justify-center px-6 py-16 text-center`}>
      {isChunk ? (
        <>
          <p className="mb-6 text-[11px] font-semibold tracking-[0.25em] text-faint uppercase">
            Atualizando
          </p>
          <h1 className="font-display mb-6 text-[clamp(3rem,10vw,6rem)] leading-none font-normal tracking-[-0.02em] text-ink">
            Só um instante
          </h1>
          <p className="max-w-[36ch] text-[15px] leading-relaxed text-mid">
            O site foi atualizado. Recarregando a página automaticamente…
          </p>
        </>
      ) : (
        <>
          <p className="mb-6 text-[11px] font-semibold tracking-[0.25em] text-faint uppercase">
            Erro inesperado
          </p>
          <h1 className="font-display mb-6 text-[clamp(3rem,10vw,6rem)] leading-none font-normal tracking-[-0.02em] text-ink">
            Algo deu errado
          </h1>
          <p className="mb-10 max-w-[36ch] text-[15px] leading-relaxed text-mid">
            Nossa equipe já foi avisada. Tenta recarregar a página, se continuar acontecendo, entra em contato com a loja.
          </p>
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <button onClick={() => reset()} className="btn-primary px-8 py-3.5 text-[13px]">
              Tentar de novo
            </button>
            <Link href="/" className="relative border-b border-mist-d pb-px text-[13px] text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:border-ink hover:text-ink">
              Voltar ao início
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
