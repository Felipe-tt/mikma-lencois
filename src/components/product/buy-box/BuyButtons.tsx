import type { BuyBoxModel } from './buyBoxModel';

// Comprar agora e adicionar ao carrinho.
export function BuyButtons({ f }: { f: BuyBoxModel }) {
  const { loading, adding, buyingNow, cartError, selectedVariant, outOfStock, addToCart, buyNow, busy } = f;
  return (
    <>
      {/* CTAs, padrão "Comprar agora" + "Adicionar ao carrinho" (Amazon).
            Em mobile essas ações moram só na barra fixa abaixo, pra não duplicar o CTA. */}
      <div className="border-mist hidden flex-col gap-2 border-t pt-5 sm:flex">
        {/* Enquanto adiciona, o botão continua habilitado (aria-disabled e
              o clique ignorado): desabilitar tirava o foco dele, e ao fechar
              o "Adicionado" o foco caía no topo da página. Também não fica
              mais cinza por um instante, o que parecia erro. */}
        <button
          onClick={() => {
            if (!busy) buyNow();
          }}
          disabled={outOfStock || !selectedVariant || loading}
          aria-disabled={busy || undefined}
          className={[
            'w-full h-12 rounded-full text-[14px] font-semibold border transition-[background-color,border-color,color,scale] duration-150 flex items-center justify-center gap-2',
            outOfStock || !selectedVariant
              ? 'cursor-not-allowed bg-warm text-faint border-mist'
              : buyingNow
                ? 'cursor-wait bg-ink text-paper border-ink'
                : adding
                  ? 'cursor-wait bg-ink text-paper border-ink'
                  : 'bg-ink text-paper border-ink hover:bg-clay hover:border-clay active:scale-[0.97]',
          ].join(' ')}
        >
          {/* Texto num span só: com o "agora" separado, o gap do flex
                somava ao espaço e ficava "Comprar  agora". */}
          {buyingNow ? (
            <>
              <span className="spinner" />
              Preparando…
            </>
          ) : (
            <span>
              Comprar<span className="hidden min-[380px]:inline"> agora</span>
            </span>
          )}
        </button>
        <button
          onClick={() => {
            if (!busy) addToCart();
          }}
          disabled={outOfStock || !selectedVariant || loading}
          aria-disabled={busy || undefined}
          className={[
            'w-full h-12 rounded-full text-[14px] font-semibold border transition-[background-color,border-color,color,scale] duration-150 flex items-center justify-center gap-2',
            outOfStock || !selectedVariant
              ? 'cursor-not-allowed bg-warm text-faint border-mist'
              : busy
                ? 'cursor-wait bg-paper text-ink border-ink'
                : 'bg-paper text-ink border-ink hover:bg-warm active:scale-[0.97]',
          ].join(' ')}
        >
          {outOfStock ? (
            'Fora de estoque'
          ) : adding ? (
            <>
              <span className="spinner-dark" />
              Adicionando…
            </>
          ) : (
            'Adicionar ao carrinho'
          )}
        </button>
        {cartError && (
          <p role="alert" className="text-[12px] leading-snug text-red-600">
            {cartError}
          </p>
        )}
      </div>
    </>
  );
}
