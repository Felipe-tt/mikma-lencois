import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import { Skeleton } from '@/components/ui/Skeleton';

// Espelha o layout atual da home (foto escura em tela cheia com o texto
// embaixo, faixa de vantagens, título, categorias e grade), que é a rota
// mais acessada a cair aqui. Antes desenhava um topo claro só de texto: a
// tela piscava de bege para a foto escura e o conteúdo pulava de lugar.
export default function ShopLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando">
      {/* Modo Natal: o topo da home é o banner de Natal (arte de fundo e
          texto por cima), então o esqueleto também tem a mesma altura. */}
      <section aria-hidden="true" className="natal-hero natal-only theme-locked">
        <div className="container-shop flex min-h-[clamp(440px,68vh,640px)] flex-col items-center justify-center gap-5 py-16 sm:py-20">
          <div className="h-3 w-28 animate-pulse rounded-full bg-white/15" />
          <div className="h-[clamp(5rem,13vw,10rem)] w-[80%] max-w-[640px] animate-pulse rounded-xl bg-white/15" />
          <div className="h-12 w-52 animate-pulse rounded-full bg-white/20" />
        </div>
      </section>
      <section aria-hidden="true" className="natal-off theme-locked bg-ink">
        <div className="container-shop flex min-h-[calc(86svh-56px)] flex-col justify-end pt-32 pb-10 sm:min-h-[min(calc(92vh-60px),880px)] sm:pb-16">
          <div className="mb-5 h-3 w-48 animate-pulse rounded-full bg-paper/10 sm:mb-7" />
          {['w-[78%]', 'w-[88%]', 'w-[66%]'].map(w => (
            <div
              key={w}
              className={`mb-2 h-[clamp(2.6rem,7.6vw,6.6rem)] max-w-[620px] animate-pulse rounded-xl bg-paper/10 ${w}`}
            />
          ))}
          <div className="mt-5 flex flex-col gap-6 sm:mt-8 sm:flex-row sm:items-center sm:gap-10">
            <div className="flex w-full max-w-[36ch] flex-col gap-2">
              <div className="h-4 w-full animate-pulse rounded-full bg-paper/10" />
              <div className="h-4 w-2/3 animate-pulse rounded-full bg-paper/10" />
            </div>
            <div className="h-12 w-44 shrink-0 animate-pulse rounded-full bg-paper/20" />
          </div>
        </div>
      </section>
      <section aria-hidden="true" className="border-mist bg-paper border-b">
        <div className="container-shop grid grid-cols-2 gap-4 py-5 sm:flex sm:gap-10 sm:py-6">
          {[1, 2, 3, 4].map(i => (
            <Skeleton key={i} className="h-4 w-36" />
          ))}
        </div>
      </section>

      <section className="bg-paper">
        <div className="container-shop flex items-end justify-between pt-14 pb-7 sm:pt-20">
          <Skeleton className="h-8 w-48 sm:h-11 sm:w-64" />
          <Skeleton className="mb-1 h-3 w-16" />
        </div>
        <div className="container-shop flex gap-2 pb-8 sm:pb-10">
          {['w-20', 'w-28', 'w-20'].map((w, i) => (
            <Skeleton key={i} className={`h-10 shrink-0 !rounded-full ${w}`} />
          ))}
        </div>
        <div className="container-shop pb-20">
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
