import type { CartModel } from './cartModel';

// Cabeçalho: título e contagem.
export function CartHeader({ f }: { f: CartModel }) {
  const { headingRef, totalItems } = f;
  return (
    <>
      {/* Header */}
      <div className="border-mist border-b">
        {/* Título e contagem. Sem o rótulo "Seu carrinho" em cima: repetia
            o título logo abaixo. */}
        <div className="container-shop py-6 sm:py-8">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-3xl leading-tight font-normal text-ink focus:outline-none sm:text-4xl"
          >
            Carrinho
          </h1>
          <p className="tabular-nums mt-2 text-[12px] font-semibold text-faint">
            {totalItems} {totalItems === 1 ? 'item' : 'itens'}
          </p>
        </div>
      </div>
    </>
  );
}
