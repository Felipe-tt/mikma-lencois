import { Skeleton } from '@/components/ui/Skeleton';

// Mesmo topo centralizado da página e o bloco da calculadora.
export default function Loading() {
  return (
    <div aria-busy="true" className="mx-auto flex max-w-3xl flex-col items-center px-4 py-10 sm:py-14">
      <span className="sr-only">Carregando</span>
      <Skeleton className="mb-4 h-3 w-32" />
      <Skeleton className="mb-2 h-10 w-[85%] sm:h-12" />
      <Skeleton className="mb-4 h-10 w-[60%] sm:h-12" />
      <Skeleton className="mb-10 h-4 w-[70%]" />
      <div className="border border-mist flex w-full flex-col gap-4 rounded-2xl p-5 sm:p-6">
        <Skeleton className="h-4 w-48" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
        <Skeleton className="h-12 w-full !rounded-full" />
      </div>
    </div>
  );
}
