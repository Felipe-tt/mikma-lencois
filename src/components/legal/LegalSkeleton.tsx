import { Skeleton } from '@/components/ui/Skeleton';

/** Mesmo esqueleto do LegalPage (título, atalhos e texto), para termos, privacidade e afins. */
export function LegalSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando</span>
      <div className="container-shop pt-8 pb-8 sm:pt-12 sm:pb-10">
        <Skeleton className="mb-6 h-3 w-32" />
        <Skeleton className="h-10 w-3/4 max-w-xl sm:h-12" />
        <Skeleton className="mt-4 h-3 w-44" />
      </div>
      <div className="border-mist border-t">
        <div className="container-shop grid gap-8 py-10 pb-20 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <div className="flex flex-wrap gap-2 lg:hidden">
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-10 w-28 !rounded-full" />
            ))}
          </div>
          <div className="hidden flex-col gap-2 lg:flex">
            <Skeleton className="mb-2 h-2.5 w-20" />
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-4 w-40" />
            ))}
          </div>
          <div className="flex max-w-[70ch] flex-col gap-3">
            {[0, 1, 2].map(s => (
              <div key={s} className="mb-6 flex flex-col gap-2">
                <Skeleton className="mb-2 h-6 w-1/2" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
