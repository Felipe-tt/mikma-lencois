import Image from 'next/image';

import { Skeleton } from '@/components/ui/Skeleton';

/** Mesmo desenho da tela do "Montar junto" (cabeçalho, catálogo e carrinho) enquanto ela abre. */
export function BuildSkeleton() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden" aria-busy="true">
      <span className="sr-only">Abrindo o carrinho</span>
      <header className="border-mist bg-paper shrink-0 border-b">
        <div className="flex h-14 items-center gap-3 px-4 md:px-6">
          <Image
            src="/logo-clay.png"
            alt="Mikma Lençóis"
            width={76}
            height={28}
            className="h-7 w-auto shrink-0"
            priority
          />
          <span className="h-6 w-px shrink-0 bg-mist" aria-hidden="true" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-2 w-24" />
            <Skeleton className="h-4 w-40" />
          </div>
        </div>
      </header>
      <div className="mx-3 my-2 flex shrink-0 gap-1 rounded-full bg-warm p-1.5 md:hidden">
        {[1, 2, 3].map(i => (
          <Skeleton key={i} className="h-9 flex-1 !rounded-full" />
        ))}
      </div>
      <div className="min-h-0 flex-1 md:grid md:grid-cols-[minmax(0,1fr)_360px] lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="hidden flex-col gap-4 p-4 md:flex md:p-6">
          <Skeleton className="h-11 w-full !rounded-full" />
          <div className="flex gap-2">
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-8 w-24 !rounded-full" />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton aspect-square !rounded-xl" />
            ))}
          </div>
        </div>
        <aside className="border-mist flex flex-col gap-3 p-4 md:border-l md:bg-warm/20">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex items-center gap-3">
              <div className="skeleton h-14 w-14 shrink-0 !rounded-lg" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}
