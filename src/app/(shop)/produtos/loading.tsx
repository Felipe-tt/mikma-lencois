import { ProductCardSkeleton, Skeleton } from '@/components/ui/Skeleton';

// Mesmo desenho da página de produtos (título com a ordem ao lado, abas de
// categoria, tamanhos, preço e cor, grade). Antes desenhava uma lateral de
// filtros que a página não tem mais: a grade chegava mais larga e tudo pulava.
export default function ProductsLoading() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando produtos</span>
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
        {/* Preço e cor: duas linhas no celular, uma no computador. */}
        <div className="mb-6 flex flex-col gap-1.5 overflow-hidden sm:mb-8 sm:flex-row sm:gap-10">
          <div className="flex h-11 items-center gap-2">
            <Skeleton className="h-3 w-[4.75rem] shrink-0" />
            {['w-28', 'w-32', 'w-36'].map(w => (
              <Skeleton key={w} className={`h-11 shrink-0 !rounded-full ${w}`} />
            ))}
          </div>
          <div className="flex h-11 items-center gap-4">
            <Skeleton className="h-3 w-[4.75rem] shrink-0 sm:w-8" />
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="size-7 shrink-0 !rounded-full" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 xl:grid-cols-4 imenso:grid-cols-5">
          {Array.from({ length: 12 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
