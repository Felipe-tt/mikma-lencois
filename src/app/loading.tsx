import { Skeleton } from '@/components/ui/Skeleton';

export default function RootLoading() {
  return (
    <div className="flex min-h-screen bg-warm">
      <div className="hidden w-[45%] bg-ink lg:block" />
      <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
        <div className="flex w-full max-w-sm flex-col gap-5">
          <Skeleton className="mb-3 h-9 w-32" />
          <Skeleton className="mb-3 h-4 w-48" />
          <div className="flex flex-col gap-5">
            <div>
              <Skeleton className="mb-2 h-2.5 w-16" />
              <Skeleton className="h-12 w-full" />
            </div>
            <div>
              <Skeleton className="mb-2 h-2.5 w-16" />
              <Skeleton className="h-12 w-full" />
            </div>
            <Skeleton className="h-12 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
