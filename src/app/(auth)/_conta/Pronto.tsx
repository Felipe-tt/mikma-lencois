'use client';
import { focusOnMount } from '@/lib/auth/formFocus';

import type { Final } from './Etiqueta';
import { primeiroNome } from './primeiroNome';

/**
 * Quanto o fim fica na tela antes de voltar para a loja: o tempo do bordado
 * (cena.fechar). Inteiro para a conta nova; curto para quem só entrou de novo,
 * que quer é chegar na loja. Com menos movimento não há o que esperar.
 */
export function esperaDoFim(contaNova: boolean) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  return contaNova ? 1950 : 600;
}

/** Para onde a pessoa volta, em palavras ("Voltando para o seu carrinho."). */
export function destinoEmPalavras(path: string | null) {
  if (path?.startsWith('/carrinho')) return 'Voltando para o seu carrinho.';
  if (path?.startsWith('/checkout')) return 'Voltando para a sua compra.';
  if (path?.startsWith('/favoritos')) return 'Voltando para os seus favoritos.';
  if (path?.startsWith('/conta') || path?.startsWith('/pedidos') || path?.startsWith('/perfil')) {
    return 'Abrindo a sua conta.';
  }
  return 'Voltando para a loja.';
}

/**
 * O fim: a etiqueta recebe o nome bordado e a linha a costura no lençol
 * (_conta/cena); aqui, o recado, lido pelo leitor de tela, e a volta para
 * onde a pessoa estava.
 */
export function Pronto({
  final,
  contaNova,
  destino,
  onPular,
}: {
  final: Final;
  contaNova: boolean;
  destino: string;
  /** Pula a animação e segue já. */
  onPular: () => void;
}) {
  const nome = primeiroNome(final.nome);
  return (
    <>
      <div role="status">
        <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
          Pronto
          {nome ? (
            <>
              , <em>{nome}.</em>
            </>
          ) : (
            '.'
          )}
        </h1>
        <p className="aut-apoio mt-2.5">
          {contaNova ? 'Sua conta está criada. ' : ''}
          {destino}
        </p>
      </div>
      <button type="button" onClick={onPular} className="aut-link mt-1">
        Continuar agora
      </button>
    </>
  );
}
