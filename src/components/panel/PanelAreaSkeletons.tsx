/**
 * Esqueletos com o mesmo desenho da tela que vem depois (Início, pedidos,
 * pedido, trocas, mensagens). Antes cada tela passava por dois esqueletos
 * diferentes (o da rota e o da consulta) e só então pelo conteúdo, com
 * outro tamanho: a página "pulava" três vezes até assentar. Os mesmos
 * componentes servem ao loading.tsx da rota e à espera dos dados.
 * Usam o .skeleton compartilhado (brilho que passa, parado com "menos
 * movimento") no lugar do animate-pulse, que piscava a tela inteira.
 * O "Carregando" vai num texto só para leitor de tela: aria-label numa div
 * sem papel é proibido pelo ARIA e o leitor o ignora (o axe acusava
 * aria-prohibited-attr quando a tela ainda estava no esqueleto).
 */

const bar = 'skeleton bg-mist';
const soft = 'skeleton';

/** Vendas do Início: período, número grande, gráfico e destaques. */
export function SalesSkeleton() {
  return (
    <div aria-hidden="true" className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <div className={`h-5 w-20 ${bar}`} />
        <div className="skeleton h-12 w-28 rounded-xl bg-warm sm:h-10" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="border bg-paper rounded-2xl border-mist/80 p-5 sm:p-6">
          <div className={`mx-auto mb-6 h-5 w-40 sm:mx-0 ${bar}`} />
          <div className={`h-4 w-36 ${soft}`} />
          <div className={`mt-3 h-11 w-56 sm:h-14 ${bar}`} />
          <div className={`mt-4 h-4 w-full max-w-md ${soft}`} />
          <div className={`mt-10 h-[220px] w-full ${soft}`} />
        </div>
        <div className="border bg-paper self-start rounded-2xl border-mist/80 p-5">
          <div className={`mb-5 h-5 w-44 ${bar}`} />
          {[1, 2, 3].map(i => (
            <div key={i} className="flex gap-3.5 py-3">
              <div className="skeleton size-12 rounded-xl bg-warm" />
              <div className="flex-1">
                <div className={`h-3.5 w-24 ${soft}`} />
                <div className={`mt-2 h-4 w-40 ${bar}`} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Início: saudação, vendas e os últimos pedidos. */
export function HomeSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto max-w-6xl">
      <span className="sr-only">Carregando o resumo</span>
      <div className="mb-6">
        <div className={`h-8 w-40 ${bar}`} />
        <div className={`mt-2 h-4 w-72 max-w-full ${soft}`} />
      </div>
      <SalesSkeleton />
      <div className="mb-3 flex items-center justify-between">
        <div className={`h-5 w-36 ${bar}`} />
        <div className={`h-3.5 w-16 ${soft}`} />
      </div>
      <div className="border bg-paper divide-y divide-mist/70 overflow-hidden rounded-2xl border-mist/80">
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
              <div className={`h-3.5 w-32 ${bar}`} />
              <div className="skeleton h-5 w-20 rounded-full bg-warm" />
            </div>
            <div className={`h-3.5 w-24 ${soft}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Linhas da lista de pedidos (mesma altura da linha de verdade). */
function OrderRows({ rows }: { rows: number }) {
  return (
    <div className="border border-mist divide-y divide-mist overflow-hidden rounded-xl">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="bg-white flex flex-col gap-2 px-5 py-4 dark:bg-warm">
          <div className="flex items-center justify-between gap-3">
            <div className={`h-4 w-36 ${bar}`} />
            <div className={`h-4 w-16 ${bar}`} />
          </div>
          <div className="flex gap-2">
            <div className="skeleton h-5 w-20 rounded-full bg-warm" />
            <div className={`h-5 w-20 ${soft}`} />
          </div>
          <div className={`h-3 w-2/3 ${soft}`} />
          <div className={`h-3 w-1/2 ${soft}`} />
        </div>
      ))}
    </div>
  );
}

/** Lista de pedidos: contagem do dia, filtros, busca e linhas. */
export function OrdersSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto max-w-6xl">
      <span className="sr-only">Carregando pedidos</span>
      <div className="mb-6">
        <div className={`hidden h-8 w-32 lg:block ${bar}`} />
        <div className={`mt-1 h-3.5 w-40 ${soft}`} />
      </div>
      <div className="mb-5 flex flex-col gap-3">
        <div className="flex gap-2 overflow-hidden pb-1">
          {[64, 108, 96, 92].map(w => (
            <div key={w} className="skeleton h-10 shrink-0 rounded-full bg-mist/70" style={{ width: w }} />
          ))}
        </div>
        <div className="border border-mist bg-white h-[42px] rounded-xl dark:bg-warm" />
      </div>
      <OrderRows rows={5} />
    </div>
  );
}

/** Pedido: cabeçalho, resumo com os passos e os cartões. */
export function OrderSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto max-w-5xl">
      <span className="sr-only">Carregando o pedido</span>
      <div className="mb-5 flex items-start gap-2">
        <div className="-ml-2 h-10 w-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <div className={`h-6 w-52 max-w-[70%] ${bar}`} />
            <div className="skeleton h-5 w-16 rounded-full bg-warm" />
          </div>
          <div className={`mt-2 h-3.5 w-40 ${soft}`} />
        </div>
      </div>
      <div className="border border-mist bg-paper mb-4 rounded-2xl px-5 py-4">
        <div className="grid grid-cols-3 gap-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <div className={`h-2.5 w-10 ${soft}`} />
              <div className={`h-5 w-16 ${bar}`} />
            </div>
          ))}
        </div>
        <div className="border-mist mt-4 flex justify-around border-t pt-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <div className="skeleton h-7 w-7 rounded-full bg-mist" />
              <div className={`h-3 w-12 ${soft}`} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <div className="border-mist bg-paper h-36 rounded-xl border-2" />
        {[1, 2].map(i => (
          <div key={i} className="border border-mist bg-paper flex flex-col gap-3 rounded-2xl px-5 py-4">
            <div className={`h-4 w-32 ${bar}`} />
            <div className="flex items-center gap-3.5">
              <div className="skeleton h-20 w-16 shrink-0 rounded-xl bg-warm" />
              <div className="flex flex-1 flex-col gap-2">
                <div className={`h-3.5 w-3/4 ${bar}`} />
                <div className={`h-3 w-1/2 ${soft}`} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Cartões de troca (só a lista: o título da tela já está na página). */
export function ReturnsListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">Carregando trocas</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="border border-mist bg-paper flex flex-col gap-2.5 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-2">
              <div className="skeleton h-5 w-20 rounded-full bg-warm" />
              <div className={`h-5 w-14 ${soft}`} />
            </div>
            <div className={`h-3 w-20 ${soft}`} />
          </div>
          <div className={`h-3.5 w-40 ${bar}`} />
          <div className={`h-3 w-3/4 ${soft}`} />
          <div className="mt-1 flex gap-2">
            <div className="skeleton h-10 w-28 rounded-full bg-mist/70" />
            <div className="skeleton h-10 w-28 rounded-full bg-warm" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Trocas inteira (rota): título, filtros e cartões. */
export function ReturnsSkeleton() {
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <div className={`h-8 w-56 max-w-full ${bar}`} />
        <div className={`mt-2 h-3.5 w-72 max-w-full ${soft}`} />
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        {[64, 100, 96, 104].map(w => (
          <div key={w} className="skeleton h-12 rounded-full bg-mist/70" style={{ width: w }} />
        ))}
      </div>
      <ReturnsListSkeleton />
    </div>
  );
}

/** Mensagens: título e a caixa com a lista de conversas. */
export function MessagesSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto max-w-6xl">
      <span className="sr-only">Carregando mensagens</span>
      <div className="mb-6">
        <div className={`h-8 w-36 ${bar}`} />
        <div className={`mt-2 h-3.5 w-80 max-w-full ${soft}`} />
      </div>
      <div className="border border-mist bg-paper flex h-[calc(100dvh-var(--panel-tabbar-h)-env(safe-area-inset-bottom)-200px)] min-h-[380px] overflow-hidden rounded-xl lg:h-[calc(100vh-220px)] lg:min-h-[500px]">
        <div className="border-mist flex w-full shrink-0 flex-col border-r sm:w-[300px]">
          <div className="border-mist h-[41px] shrink-0 border-b bg-warm" />
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="border-mist flex flex-col gap-2 border-b px-4 py-3.5">
              <div className="flex items-center gap-2">
                <div className="skeleton h-6 w-6 shrink-0 rounded-full bg-mist" />
                <div className={`h-3.5 w-32 ${bar}`} />
              </div>
              <div className={`ml-8 h-3 w-40 ${soft}`} />
            </div>
          ))}
        </div>
        <div className="hidden flex-1 sm:block" />
      </div>
    </div>
  );
}
