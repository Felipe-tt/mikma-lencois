import { Skeleton } from '@/components/ui/Skeleton';

export default function SobreLoading() {
  return (
    <div>
      <div className="border-mist border-b">
        <div className="container-shop">
          <Skeleton className="mb-3 h-2.5 w-24" />
          <Skeleton className="mb-2 h-12 w-56" />
          <Skeleton className="h-12 w-48" />
        </div>
      </div>
      <div className="container-shop py-16 sm:py-24">
        <div className="grid gap-16 lg:grid-cols-[1fr_380px] lg:gap-24">
          <div className="flex flex-col gap-5">
            {[100, 90, 85, 80, 75].map((w, i) => (
              <Skeleton key={i} className={`h-4 w-[${w}%]`} />
            ))}
            <div className="mt-2 flex flex-col gap-4">
              {[95, 88, 92, 80].map((_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="border border-mist rounded-2xl px-6 py-5">
                <Skeleton className="mb-3 h-2.5 w-20" />
                <Skeleton className="h-7 w-32" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
