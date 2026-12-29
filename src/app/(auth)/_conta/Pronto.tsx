'use client';
import { focusOnMount } from '@/lib/auth/formFocus';

import { primeiroNome } from './primeiroNome';

/** O botão do fim diz para onde a pessoa vai: de volta ao que estava fazendo, ou para a loja. */
export function destinoEmPalavras(path: string | null) {
  if (path?.startsWith('/carrinho')) return 'Voltar para o carrinho';
  if (path?.startsWith('/checkout')) return 'Continuar a compra';
  if (path?.startsWith('/favoritos')) return 'Ver meus favoritos';
  if (path?.startsWith('/conta') || path?.startsWith('/pedidos') || path?.startsWith('/perfil')) {
    return 'Abrir minha conta';
  }
  return 'Ir para a loja';
}

/**
 * Boas-vindas de quem acabou de criar a conta, com a luz da janela indo até
 * o nome. Fica até a pessoa tocar no botão. Quem só entrou de novo não passa
 * por aqui: vai direto para onde estava.
 */
export function Pronto({ nome, destino, onSeguir }: { nome: string; destino: string; onSeguir: () => void }) {
  const quem = primeiroNome(nome);
  return (
    <>
      <div role="status">
        <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
          Boas-vindas à Mikma
          {quem ? (
            <>
              , <em>{quem}.</em>
            </>
          ) : (
            '.'
          )}
        </h1>
        <p className="aut-apoio mt-3">Sua conta está criada.</p>
      </div>
      <button type="button" onClick={onSeguir} className="aut-botao mt-7">
        {destino}
      </button>
    </>
  );
}
