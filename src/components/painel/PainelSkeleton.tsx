export function PainelSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex animate-pulse flex-col gap-5">
      {/* Header */}
      <div className="mb-2 flex items-center justify-between">
        <div>
          <div className="mb-2 h-3 w-16 rounded-sm bg-mist" />
          <div className="h-7 w-48 rounded-sm bg-mist" />
        </div>
        <div className="h-9 w-28 rounded-sm bg-mist" />
      </div>
      {/* Rows */}
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="border border-mist flex items-center gap-4 rounded-xl p-4">
          <div className="h-8 w-8 shrink-0 rounded-full bg-mist" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3.5 w-1/3 rounded-sm bg-mist" />
            <div className="h-3 w-1/2 rounded-sm bg-warm" />
          </div>
          <div className="h-6 w-20 rounded-sm bg-mist" />
        </div>
      ))}
    </div>
  );
}

export function PainelDashboardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-6">
      <div className="h-7 w-48 rounded-sm bg-mist" />
      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[1,2,3,4].map(i => (
          <div key={i} className="border border-mist rounded-xl p-5">
            <div className="mb-3 h-3 w-20 rounded-sm bg-warm" />
            <div className="h-8 w-28 rounded-sm bg-mist" />
          </div>
        ))}
      </div>
      {/* Table */}
      <div className="mt-2 flex flex-col gap-3">
        {[1,2,3,4,5].map(i => (
          <div key={i} className="border border-mist flex items-center gap-4 rounded-xl p-4">
            <div className="h-3.5 w-1/3 flex-1 rounded-sm bg-mist" />
            <div className="h-3 w-20 rounded-sm bg-warm" />
            <div className="h-6 w-16 rounded-sm bg-mist" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PainelFormSkeleton() {
  return (
    <div className="flex max-w-2xl animate-pulse flex-col gap-5">
      <div className="mb-2 h-7 w-48 rounded-sm bg-mist" />
      {[1,2,3].map(i => (
        <div key={i} className="border border-mist flex flex-col gap-4 rounded-xl p-5">
          <div className="h-4 w-32 rounded-sm bg-mist" />
          <div className="h-10 rounded-sm bg-warm" />
          <div className="h-10 rounded-sm bg-warm" />
        </div>
      ))}
    </div>
  );
}

/** Detalhe de um registro (ex.: pedido): título, ações e cartões em duas colunas. */
export function PainelDetailSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-5">
      <div className="h-3 w-24 rounded-sm bg-mist" />
      <div className="flex items-center justify-between gap-4">
        <div className="h-7 w-56 rounded-sm bg-mist" />
        <div className="h-9 w-32 rounded-full bg-mist" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          {[1, 2].map(i => (
            <div key={i} className="border border-mist flex flex-col gap-3 rounded-xl p-5">
              <div className="h-4 w-32 rounded-sm bg-mist" />
              {[1, 2, 3].map(j => (
                <div key={j} className="flex items-center gap-3">
                  <div className="h-12 w-12 shrink-0 rounded-lg bg-warm" />
                  <div className="h-3.5 flex-1 rounded-sm bg-warm" />
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="border border-mist flex h-fit flex-col gap-3 rounded-xl p-5">
          <div className="h-4 w-24 rounded-sm bg-mist" />
          {[1, 2, 3, 4].map(j => <div key={j} className="h-3.5 rounded-sm bg-warm" />)}
        </div>
      </div>
    </div>
  );
}
