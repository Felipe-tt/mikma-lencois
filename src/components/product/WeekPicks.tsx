import { ProductCard } from '@/components/product/ProductCard';
import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import type { Product } from '@/types';

/**
 * "Escolhas da semana" embaixo de uma tela vazia (carrinho, favoritos,
 * pedidos, busca sem resultado): a pessoa escolhe dali em vez de só ver um
 * botão. `null` reserva o espaço enquanto os produtos chegam.
 */
export function WeekPicks({ products }: { products: Product[] | null }) {
  if (products?.length === 0) return null;
  return (
    <section aria-labelledby="sugestoes-vazio" className="mx-auto mt-12 w-full max-w-5xl text-left">
      <h2 id="sugestoes-vazio" className="font-display mb-5 text-center text-2xl font-normal text-ink">
        Escolhas da semana
      </h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 lg:grid-cols-4">
        {products
          ? products.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 2} />)
          : Array.from({ length: 4 }, (_, i) => <ProductCardSkeleton key={i} />)}
      </div>
    </section>
  );
}
