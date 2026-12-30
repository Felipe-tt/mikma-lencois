import { Skeleton } from '@/components/ui/Skeleton';

// Mesmo desenho da página do produto (miniaturas + foto 4:5 à esquerda,
// nome e caixa de compra à direita), pra nada pular quando ela chega.
export default function ProductLoading() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando produto</span>
      <div className="border-mist border-b bg-warm/40">
        <div className="container-shop py-4">
          <Skeleton className="h-3 w-64" />
        </div>
      </div>
      <div className="container-shop py-8 pb-28 sm:pb-16">
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,1fr)_320px] md:gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12 xl:grid-cols-[minmax(0,1fr)_420px] imenso:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_440px]">
          <div className="flex min-w-0 gap-3 sm:gap-4">
            <div className="hidden w-[72px] shrink-0 flex-col gap-2.5 lg:flex">
              {[1, 2, 3].map(i => (
                <Skeleton key={i} className="aspect-[4/5] w-full !rounded-xl" />
              ))}
            </div>
            <Skeleton className="aspect-[4/5] flex-1 !rounded-3xl" />
          </div>

          <div className="flex flex-col gap-5 imenso:col-start-3">
            <div className="flex flex-col gap-2.5">
              <Skeleton className="h-2.5 w-20" />
              <Skeleton className="h-8 w-11/12" />
              <Skeleton className="h-8 w-2/3" />
            </div>
            <div className="border border-mist flex flex-col gap-5 rounded-3xl p-5 sm:p-7">
              <Skeleton className="h-9 w-36" />
              <Skeleton className="h-12 w-full !rounded-xl" />
              <div className="border-mist flex flex-col gap-3 border-t pt-5">
                <Skeleton className="h-2.5 w-28" />
                <div className="flex gap-2">
                  {[1, 2, 3].map(i => (
                    <Skeleton key={i} className="h-11 w-28 !rounded-full" />
                  ))}
                </div>
              </div>
              <div className="border-mist hidden flex-col gap-2 border-t pt-5 sm:flex">
                <Skeleton className="h-[52px] w-full !rounded-full" />
                <Skeleton className="h-[52px] w-full !rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
