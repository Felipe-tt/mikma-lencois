import type { CartModel } from './cartModel';

// Cabeçalho: rótulo, título e contagem.
export function CartHeader({ f }: { f: CartModel }) {
  const { headingRef, totalItems } = f;
  return (
    <>
      {/* Header */}
      <div className="border-mist border-b">
        {/* Mesmo cabeçalho do catálogo: rótulo, título e contagem embaixo */}
        <div className="container-shop py-6 sm:py-8">
          <p className="mb-2 text-[10px] font-semibold tracking-[0.24em] text-faint uppercase">Seu carrinho</p>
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
