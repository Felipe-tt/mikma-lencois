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
    <div className={`${className} flex flex-col items-center justify-center px-6 py-16 text-center bg-paper`}>
      {isChunk ? (
        <>
          <p className="font-semibold text-[11px] tracking-[0.25em] uppercase text-faint mb-6">
            Atualizando
          </p>
          <h1 className="font-display font-normal text-ink leading-none tracking-[-0.02em] mb-6 text-[clamp(3rem,10vw,6rem)]">
            Só um instante
          </h1>
          <p className="text-[15px] text-mid max-w-[36ch] leading-relaxed">
            O site foi atualizado. Recarregando a página automaticamente…
          </p>
        </>
      ) : (
        <>
          <p className="font-semibold text-[11px] tracking-[0.25em] uppercase text-faint mb-6">
            Erro inesperado
          </p>
          <h1 className="font-display font-normal text-ink leading-none tracking-[-0.02em] mb-6 text-[clamp(3rem,10vw,6rem)]">
            Algo deu errado
          </h1>
          <p className="text-[15px] text-mid max-w-[36ch] leading-relaxed mb-10">
            Nossa equipe já foi avisada. Tenta recarregar a página, se continuar acontecendo, entra em contato com a loja.
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <button onClick={() => reset()} className="btn-primary px-8 py-3.5 text-[13px]">
              Tentar de novo
            </button>
            <Link href="/" className="text-[13px] text-mid hover:text-ink transition-colors border-b border-mist-d hover:border-ink pb-px">
              Voltar ao início
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
