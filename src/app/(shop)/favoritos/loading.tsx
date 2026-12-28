import { Skeleton, ProductGridSkeleton } from '@/components/ui/Skeleton';

// Mesmo cabeçalho da página (faixa clara, link de volta, título) + grade.
export default function FavoritesLoading() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando favoritos</span>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <Skeleton className="mb-5 h-3 w-28" />
          <Skeleton className="h-10 w-48" />
        </div>
      </div>
      <div className="container-shop py-6 pb-20 sm:py-8">
        <ProductGridSkeleton count={4} fourColsFrom="lg" />
      </div>
    </div>
  );
}
