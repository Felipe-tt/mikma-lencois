import { OrdersListSkeleton } from '@/components/ui/Skeleton';

// Mesmo cabeçalho da página pronta: antes o esqueleto vinha sem ele e o
// título "Meus pedidos" empurrava a lista para baixo ao carregar.
export default function Loading() {
  return (
    <div aria-busy="true">
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <span className="skeleton mb-5 block h-4 w-28" />
          <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
            Meus pedidos
          </h1>
        </div>
      </div>
      <div className="container-shop grid items-start gap-8 py-6 pb-20 sm:py-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12 imenso:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0">
          <OrdersListSkeleton />
        </div>
      </div>
    </div>
  );
}
