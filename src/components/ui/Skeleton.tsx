import { cn } from '@/lib/utils/cn';

interface SkeletonProps {
  className?: string;
  rounded?: boolean;
}

export function Skeleton({ className, rounded }: SkeletonProps) {
  return <div className={cn('skeleton', rounded && 'rounded-full', className)} />;
}

/* ─── Product Card Skeleton ────────────────────────────────────── */
export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col">
      {/* Imagem 4:5, mesmo formato do ProductCard */}
      <div className="skeleton aspect-[4/5] w-full !rounded-2xl" />
      {/* Info */}
      <div className="flex flex-col gap-2 pt-3.5">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mt-1 h-5 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
    </div>
  );
}

/* ─── Product Grid Skeleton ─────────────────────────────────────── */
// A grade de cada tela passa a quatro colunas num ponto diferente (os
// favoritos já no lg, 1024 px): o esqueleto segue a tela que vai aparecer.
const FOUR_COLS_FROM = { lg: 'lg:grid-cols-4 imenso:grid-cols-5', xl: 'xl:grid-cols-4' } as const;

export function ProductGridSkeleton({
  count = 8,
  fourColsFrom = 'xl',
}: {
  count?: number;
  fourColsFrom?: keyof typeof FOUR_COLS_FROM;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9',
        FOUR_COLS_FROM[fourColsFrom],
      )}
    >
      {Array.from({ length: count }).map((_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  );
}

/* ─── Cart Skeleton ─────────────────────────────────────────────── */
// Mesmo desenho da página (CartHeader + grade): a faixa do título com
// "Carrinho" e a contagem, e as duas colunas a partir do tablet. Sem a
// faixa, a lista aparecia no topo e descia quando o carrinho carregava.
export function CartSkeleton() {
  return (
    <div className="bg-paper min-h-screen" aria-busy="true">
      <span className="sr-only">Carregando o carrinho</span>
      <div className="border-mist border-b">
        <div className="container-shop py-6 sm:py-8">
          <p aria-hidden="true" className="font-display text-3xl leading-tight font-normal text-ink sm:text-4xl">
            Carrinho
          </p>
          <div className="mt-2 flex h-[18px] items-center">
            <Skeleton className="h-3 w-14" />
          </div>
        </div>
      </div>
      <div className="container-shop py-8 pb-24">
        <div className="grid grid-cols-1 items-start gap-10 md:grid-cols-[minmax(0,1fr)_300px] md:gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
          {/* Itens */}
          <div className="flex flex-col divide-y divide-mist/70">
            {[1, 2, 3].map(i => (
              <div key={i} className="flex gap-4 py-6 sm:gap-5">
                <Skeleton className="h-24 w-20 shrink-0 !rounded-xl sm:h-28 sm:w-24" />
                <div className="flex flex-1 flex-col gap-2.5">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="mt-1 h-6 w-20" />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-3">
                  <Skeleton className="h-3 w-14" />
                  <Skeleton className="h-9 w-28 !rounded-full" />
                </div>
              </div>
            ))}
          </div>
          {/* Resumo */}
          <div className="border border-mist overflow-hidden rounded-2xl bg-warm/30">
            <div className="border-mist border-b px-5 py-4">
              <Skeleton className="h-[22px] w-36" />
            </div>
            <div className="flex flex-col gap-3 px-5 py-4">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
              <div className="border-mist border-t pt-4">
                <Skeleton className="h-7 w-32" />
              </div>
              <Skeleton className="h-14 w-full !rounded-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Orders List Skeleton ──────────────────────────────────────── */
export function OrdersListSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {[1, 2, 3].map(i => (
        <div key={i} className="border border-mist bg-paper rounded-2xl p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-36" />
            </div>
            <Skeleton className="h-6 w-20" />
          </div>
          <div className="border-mist flex flex-col gap-2 border-t pt-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─── Checkout Skeleton ─────────────────────────────────────────── */
// O título aparece já na espera, no mesmo lugar e tamanho do checkout
// carregado (abaixo da faixa das etapas): antes era só leitor de tela e o
// maior texto da tela (LCP) só pintava depois do login e do carrinho, uns
// 3 s mais tarde no celular.
export function CheckoutSkeleton() {
  return (
    <div className="bg-paper min-h-screen">
      <div aria-hidden="true" className="border-mist h-14 border-b" />
      <div className="container-shop py-6 pb-20 sm:py-10">
        <h1 className="font-display mb-5 text-[1.9rem] leading-tight font-normal text-ink sm:mb-7 sm:text-[2.4rem]">
          Finalizar compra
        </h1>
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[1fr_340px]">
          <div className="flex flex-col gap-6">
            <Skeleton className="h-7 w-48" />
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-8" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-12" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-2.5 w-16" />
              <Skeleton className="h-12 w-full !rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-12" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-20" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-10" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-10" />
                <Skeleton className="h-12 w-full !rounded-xl" />
              </div>
            </div>
            <Skeleton className="mt-2 h-14 w-full !rounded-full" />
          </div>
          <div className="border border-mist flex flex-col gap-4 rounded-2xl p-7">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/4" />
            <div className="border-mist border-t pt-3">
              <Skeleton className="h-7 w-28" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Perfil Skeleton ───────────────────────────────────────────── */
export function ProfileSkeleton() {
  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-8 sm:py-12">
          <Skeleton className="mb-5 h-3 w-28" />
          <div className="flex items-center gap-5">
            <Skeleton className="h-16 w-16 shrink-0 !rounded-full" />
            <div className="flex flex-col gap-2.5">
              <Skeleton className="h-10 w-52" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
        </div>
      </div>
      <div className="container-shop grid gap-4 py-8 sm:gap-5 sm:py-12 lg:grid-cols-2">
        {[1, 2, 3, 4].map(i => (
          <Skeleton key={i} className="h-[260px] !rounded-3xl" />
        ))}
      </div>
    </div>
  );
}
