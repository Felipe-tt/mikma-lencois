import { cn } from '@/lib/utils/cn';

interface SkeletonProps {
  className?: string;
  rounded?: boolean;
}

export function Skeleton({ className, rounded }: SkeletonProps) {
  return (
    <div className={cn('skeleton', rounded && 'rounded-full', className)} />
  );
}

/* ─── Product Card Skeleton ────────────────────────────────────── */
export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col">
      {/* Imagem 4:5, mesmo formato do ProductCard */}
      <div className="skeleton aspect-[4/5] w-full !rounded-2xl" />
      {/* Info */}
      <div className="flex flex-col gap-2 pt-3.5">
        <Skeleton className="h-2.5 w-20" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mt-1 h-5 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
    </div>
  );
}

/* ─── Product Grid Skeleton ─────────────────────────────────────── */
export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  );
}

/* ─── Cart Skeleton ─────────────────────────────────────────────── */
export function CartSkeleton() {
  return (
    <div className="container-shop py-12">
      <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[1fr_360px]">
        {/* Items */}
        <div className="flex flex-col divide-y divide-mist">
          {[1,2,3].map(i => (
            <div key={i} className="flex gap-5 py-6">
              <Skeleton className="h-28 w-24 shrink-0 !rounded-xl" />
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
        {/* Summary */}
        <div className="border border-mist flex flex-col gap-5 rounded-2xl p-7">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-2/3" />
          <div className="border-mist border-t pt-4">
            <Skeleton className="h-7 w-32" />
          </div>
          <Skeleton className="h-14 w-full !rounded-full" />
        </div>
      </div>
    </div>
  );
}

/* ─── Orders List Skeleton ──────────────────────────────────────── */
export function OrdersListSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {[1,2,3].map(i => (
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

/* ─── Dashboard Skeleton ────────────────────────────────────────── */
export function DashboardSkeleton() {
  return (
    <div className="max-w-5xl">
      {/* Header */}
      <div className="mb-8">
        <Skeleton className="mb-2 h-2.5 w-16" />
        <Skeleton className="h-8 w-32" />
      </div>
      {/* KPIs */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[1,2,3,4,5].map(i => (
          <div key={i} className="border border-mist flex flex-col gap-3 rounded-xl bg-warm px-4 py-4">
            <Skeleton className="h-4 w-4" />
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-2.5 w-20" />
              <Skeleton className="h-6 w-24" />
            </div>
          </div>
        ))}
      </div>
      {/* Table header */}
      <div className="mb-4 flex items-center justify-between">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-3 w-16" />
      </div>
      {/* Table */}
      <div className="border border-mist overflow-hidden rounded-xl bg-warm">
        <div className="border-mist border-b bg-warm-d px-5 py-3">
          <Skeleton className="h-2.5 w-48" />
        </div>
        {[1,2,3,4,5].map(i => (
          <div key={i} className="border-mist flex items-center gap-6 border-b px-5 py-3.5 last:border-0">
            <Skeleton className="h-3 w-24 font-mono" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="ml-auto h-3 w-24" />
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-3 w-8" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Checkout Skeleton ─────────────────────────────────────────── */
export function CheckoutSkeleton() {
  return (
    <div className="container-shop py-10 pb-20">
      <h1 className="sr-only">Finalizar compra</h1>
      <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-7 w-48" />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-8" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-12" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
          </div>
          <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-16" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-12" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-20" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-10" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
            <div className="flex flex-col gap-1.5"><Skeleton className="h-2.5 w-10" /><Skeleton className="h-12 w-full !rounded-xl" /></div>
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
  );
}

/* ─── Perfil Skeleton ───────────────────────────────────────────── */
export function PerfilSkeleton() {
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
        {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[260px] !rounded-3xl" />)}
      </div>
    </div>
  );
}

/* ─── Account Page Skeleton ─────────────────────────────────────── */
export function AccountSkeleton() {
  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop flex flex-col gap-6 py-10 sm:flex-row sm:items-center sm:gap-8 sm:py-14">
          <Skeleton className="h-[72px] w-[72px] shrink-0 !rounded-full sm:h-20 sm:w-20" />
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-3 w-64" />
          </div>
        </div>
      </div>
      <div className="container-shop flex flex-col gap-8 py-8 sm:gap-10 sm:py-12">
        <Skeleton className="h-[148px] w-full !rounded-3xl" />
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-[88px] !rounded-2xl sm:h-[98px]" />)}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[82px] !rounded-2xl" />)}
        </div>
      </div>
    </div>
  );
}

/* ─── Order Detail Skeleton ─────────────────────────────────────── */
export function OrderDetailSkeleton() {
  return (
    <div>
      <div className="border-mist border-b">
        <div className="container-shop">
          <Skeleton className="mb-3 h-2.5 w-16" />
          <Skeleton className="h-9 w-48" />
        </div>
      </div>
      <div className="container-shop max-w-3xl py-10">
        {/* Progress bar */}
        <div className="mb-10 flex items-start gap-0">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="flex flex-1 flex-col items-center gap-2">
              <Skeleton className="h-6 w-6 rounded-full" rounded />
              <Skeleton className="h-2.5 w-14" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[1fr_280px]">
          {/* Items */}
          <div className="border border-mist flex flex-col gap-4 rounded-2xl p-5">
            <Skeleton className="h-2.5 w-24" />
            {[1, 2, 3].map(i => (
              <div key={i} className="border-mist flex justify-between border-t py-3 first:border-0 first:pt-0">
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
            <div className="border-mist flex justify-between border-t pt-3">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-6 w-24" />
            </div>
          </div>
          {/* Sidebar */}
          <div className="flex flex-col gap-4">
            {[80, 80, 60].map((_, i) => (
              <div key={i} className="border border-mist flex flex-col gap-2 rounded-2xl p-5">
                <Skeleton className="mb-1 h-2.5 w-20" />
                <Skeleton className={`h-3.5 w-full`} />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
