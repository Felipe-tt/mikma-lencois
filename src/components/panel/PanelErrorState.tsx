'use client';

import { IconAlert } from '@/components/ui/Icon';
import { useSafeReload } from '@/lib/hooks/useSafeReload';

/**
 * Mostrado quando uma consulta em tempo real falha (sem internet, sessão
 * expirada, índice faltando no Firestore).
 *
 * Existe porque várias telas do painel só tratavam o caminho feliz do
 * onSnapshot: sem callback de erro, `loading` nunca virava false e a
 * pessoa ficava olhando o esqueleto de carregamento para sempre, sem
 * nenhuma pista do que aconteceu nem o que fazer. Um erro visível e com
 * saída é sempre melhor que um carregamento infinito.
 *
 * A mensagem fala do efeito ("não deu para carregar os pedidos"), não da
 * causa técnica — quem usa o painel está atendendo cliente, não
 * depurando Firestore. O detalhe técnico vai para o console.
 */
export function PanelErrorState({
  message = 'Não foi possível carregar agora.',
  hint = 'Verifique sua conexão e tente de novo.',
  onRetry,
}: {
  message?: string;
  hint?: string;
  onRetry?: () => void;
}) {
  const { reload, checking, offline } = useSafeReload();
  return (
    <div className="panel-card panel-empty" role="alert">
      <span className="panel-empty-icon bg-amber-50 text-amber-600 dark:bg-amber-500/10">
        <IconAlert size={20} />
      </span>
      <p className="text-[15px] font-medium text-ink sm:text-[13px]">{message}</p>
      <p className="mt-1 max-w-[42ch] text-[15px] text-faint sm:text-[12px]">{hint}</p>
      <button
        onClick={onRetry ?? reload}
        aria-busy={checking || undefined}
        className="btn-outline mt-4 px-4 py-2 text-[15px] sm:text-[12px]"
      >
        {checking ? 'Tentando…' : 'Tentar de novo'}
      </button>
      {offline && (
        <p role="status" className="mt-3 text-[15px] text-ink sm:text-[13px]">
          Ainda sem internet. Espere o sinal voltar e toque de novo.
        </p>
      )}
    </div>
  );
}
