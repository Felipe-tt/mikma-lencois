'use client';
import { focusOnMount } from '@/lib/auth/formFocus';

import { primeiroNome } from './primeiroNome';

/**
 * Quanto o fim fica na tela antes de voltar para a loja: o tempo da folha
 * virar e da luz chegar ao nome (_conta/cena). Inteiro para a conta nova;
 * curto para quem só entrou de novo, que quer é chegar na loja. Com menos
 * movimento não há o que esperar.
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
 * O fim: o nome da pessoa no lençol, com a luz da janela indo até ele, e a
 * volta para onde ela estava. O recado é lido pelo leitor de tela.
 */
export function Pronto({
  nome,
  contaNova,
  destino,
  onPular,
}: {
  nome: string;
  contaNova: boolean;
  destino: string;
  /** Não espera a animação: segue já. */
  onPular: () => void;
}) {
  const quem = primeiroNome(nome);
  return (
    <>
      <div role="status">
        <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
          {contaNova ? 'Boas-vindas à Mikma' : 'Pronto'}
          {quem ? (
            <>
              , <em>{quem}.</em>
            </>
          ) : (
            '.'
          )}
        </h1>
        <p className="aut-apoio mt-3">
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
