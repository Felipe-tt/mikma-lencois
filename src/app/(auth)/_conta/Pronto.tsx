'use client';
import { focusOnMount } from '@/lib/auth/formFocus';

import { EtiquetaFinal, primeiroNome, type Final } from './Etiqueta';

/**
 * Quanto o fim fica na tela antes de voltar para a loja: o tempo do bordado
 * (auth.css). Inteiro para a conta nova; curto para quem só entrou de novo,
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
 * O fim: a etiqueta recebe o nome bordado (no computador, a etiqueta grande
 * do tecido; no celular, esta, no lugar do formulário) e a página volta
 * para onde a pessoa estava. O recado é lido pelo leitor de tela.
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
    <div className="flex flex-col">
      <EtiquetaFinal final={final} />
      <div role="status" className="mt-10 text-center lg:mt-0">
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
        <p className="aut-apoio mt-4">
          {contaNova ? 'Sua conta está criada. ' : ''}
          {destino}
        </p>
      </div>
      <button type="button" onClick={onPular} className="aut-link mt-1 self-center text-[14px]">
        Continuar agora
      </button>
    </div>
  );
}
