import { Skeleton } from '@/components/ui/Skeleton';

// Cartão centralizado, no formato das telas de confirmação/senha.
export function AuthStatusSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto flex w-full max-w-[420px] flex-col items-center py-10">
      <span className="sr-only">Carregando</span>
      <Skeleton className="mb-10 h-9 w-28" />
      <div className="flex w-full flex-col items-center gap-4">
        <Skeleton className="h-20 w-20 !rounded-full" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-4 h-12 w-full !rounded-full" />
      </div>
    </div>
  );
}
