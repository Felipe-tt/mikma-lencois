import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import { Skeleton } from '@/components/ui/Skeleton';

export default function ProdutosLoading() {
  return (
    <div>
      <div className="border-mist border-b">
        <div className="container-shop py-6 sm:py-8">
          <Skeleton className="mb-2 h-2.5 w-16" />
          <Skeleton className="h-10 w-64" />
          <Skeleton className="mt-3 h-3.5 w-24" />
        </div>
      </div>
      <div className="container-shop py-6 pb-20 sm:py-8">
        <div className="flex items-start gap-10">
          <aside className="hidden w-44 shrink-0 flex-col gap-3 lg:flex">
            {[1,2,3,4,5].map(i => <Skeleton key={i} className="h-8 w-full rounded-lg" />)}
          </aside>
          <div className="grid flex-1 grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 xl:grid-cols-4">
            {Array.from({ length: 12 }).map((_, i) => <ProductCardSkeleton key={i} />)}
          </div>
        </div>
      </div>
    </div>
  );
}
