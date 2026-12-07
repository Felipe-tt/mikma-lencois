import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import { Skeleton } from '@/components/ui/Skeleton';

// Espelha o layout atual da home (topo tipográfico + selos + grade), que é
// a rota mais acessada a cair aqui. Antes desenhava um hero antigo com uma
// faixa de 3 diferenciais que a home não tem mais, e a página "pulava"
// quando o conteúdo de verdade chegava.
export default function ShopLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando">
      {/* Modo Natal: o topo da home é a arte de Natal, então o esqueleto
          também (sem isso a página pulava quando a arte chegava). */}
      <section aria-hidden="true" className="natal-hero natal-only theme-locked">
        <div className="mx-auto max-w-[1180px] pt-4 sm:px-6 sm:pt-6">
          <div className="aspect-[1254/710] w-full animate-pulse bg-white/10" />
        </div>
        <div className="container-shop flex flex-col items-center gap-5 pt-2 pb-14 sm:pt-4 sm:pb-20">
          <div className="h-7 w-36 animate-pulse rounded-full bg-white/15" />
          <div className="h-[clamp(2.4rem,6.4vw,5rem)] w-[80%] max-w-[640px] animate-pulse rounded-xl bg-white/15" />
          <div className="h-12 w-52 animate-pulse rounded-full bg-white/20" />
        </div>
      </section>
      <section className="border-mist bg-paper natal-off border-b">
        <div className="container-shop pt-16 pb-14 sm:pt-24 sm:pb-20">
          <Skeleton className="mb-10 h-3 w-56 sm:mb-14" />
          <Skeleton className="mb-3 h-[clamp(2.4rem,8.5vw,8rem)] w-[85%]" />
          <Skeleton className="mb-3 h-[clamp(2.4rem,8.5vw,8rem)] w-[70%]" />
          <Skeleton className="h-[clamp(2.4rem,8.5vw,8rem)] w-[60%]" />
          <div className="mt-8 flex flex-col gap-7 sm:mt-10">
            <div className="flex max-w-[42ch] flex-col gap-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
            <Skeleton className="h-[52px] w-44 !rounded-full" />
          </div>
          <div className="mt-12 grid grid-cols-2 gap-4 border-t border-mist-d/70 pt-8 sm:flex sm:gap-10">
            {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-10 w-44 !rounded-full" />)}
          </div>
        </div>
      </section>

      <section className="bg-paper">
        <div className="container-shop flex items-baseline justify-between pt-14 pb-8 sm:pt-20">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="container-shop pb-20">
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />)}
          </div>
        </div>
      </section>
    </div>
  );
}
