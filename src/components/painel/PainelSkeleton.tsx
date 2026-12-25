/*
 * Esqueletos genéricos do painel. Usam o .skeleton compartilhado (brilho
 * que passa, parado com "menos movimento") em vez do animate-pulse, que
 * piscava a tela inteira. O fundo do painel já é bg-warm, a cor do
 * .skeleton: por isso os cartões são bg-paper (como os de verdade) e as
 * barras soltas no fundo usam bg-mist, senão sumiam.
 */
const bar = 'skeleton bg-mist';
const soft = 'skeleton';
const card = 'border border-mist bg-paper';

export function PainelSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="mb-2 flex items-center justify-between">
        <div>
          <div className={`mb-2 h-3 w-16 ${bar}`} />
          <div className={`h-7 w-48 ${bar}`} />
        </div>
        <div className={`h-9 w-28 ${bar}`} />
      </div>
      {/* Rows */}
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`${card} flex items-center gap-4 rounded-xl p-4`}>
          <div className={`h-8 w-8 shrink-0 !rounded-full ${soft}`} />
          <div className="flex flex-1 flex-col gap-2">
            <div className={`h-3.5 w-1/3 ${soft}`} />
            <div className={`h-3 w-1/2 ${soft}`} />
          </div>
          <div className={`h-6 w-20 ${soft}`} />
        </div>
      ))}
    </div>
  );
}

export function PainelDashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className={`h-7 w-48 ${bar}`} />
      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className={`${card} rounded-xl p-5`}>
            <div className={`mb-3 h-3 w-20 ${soft}`} />
            <div className={`h-8 w-28 ${soft}`} />
          </div>
        ))}
      </div>
      {/* Table */}
      <div className="mt-2 flex flex-col gap-3">
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className={`${card} flex items-center gap-4 rounded-xl p-4`}>
            <div className={`h-3.5 w-1/3 flex-1 ${soft}`} />
            <div className={`h-3 w-20 ${soft}`} />
            <div className={`h-6 w-16 ${soft}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PainelFormSkeleton() {
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className={`mb-2 h-7 w-48 ${bar}`} />
      {[1, 2, 3].map(i => (
        <div key={i} className={`${card} flex flex-col gap-4 rounded-xl p-5`}>
          <div className={`h-4 w-32 ${soft}`} />
          <div className={`h-10 ${soft}`} />
          <div className={`h-10 ${soft}`} />
        </div>
      ))}
    </div>
  );
}
