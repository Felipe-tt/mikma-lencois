import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import { Skeleton } from '@/components/ui/Skeleton';

// Mesmo desenho da página de produtos (título com a ordem ao lado, abas de
// categoria, tamanhos e grade). Antes desenhava uma lateral de filtros que
// a página não tem mais: a grade chegava mais larga e tudo pulava de lugar.
export default function ProdutosLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando produtos">
      <div className="container-shop pt-6 pb-4 sm:pt-9 sm:pb-5">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0 flex-1">
            <Skeleton className="mb-2 h-2.5 w-16" />
            <Skeleton className="h-[2.4rem] w-[min(16rem,60%)] sm:h-10" />
            <Skeleton className="mt-2 h-3 w-20" />
          </div>
          <Skeleton className="h-11 w-[150px] shrink-0 !rounded-full" />
        </div>
      </div>
      <div className="border-mist border-y">
        <div className="container-shop flex h-12 items-center gap-6 overflow-hidden sm:gap-8">
          {['w-10', 'w-[104px]', 'w-16', 'w-16'].map((w, i) => (
            <Skeleton key={i} className={`h-3.5 shrink-0 ${w}`} />
          ))}
        </div>
      </div>
      <div className="container-shop pt-5 pb-20 sm:pt-7">
        <div className="-mx-4 mb-6 flex gap-2.5 overflow-hidden px-4 sm:mx-0 sm:mb-8 sm:px-0">
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-[5.4rem] w-[5.6rem] shrink-0 !rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 xl:grid-cols-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
