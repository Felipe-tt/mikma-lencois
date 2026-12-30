/**
 * Esqueleto da página do pedido com as medidas da página pronta: cabeçalho
 * com fundo e espaçamento iguais (o genérico vinha sem fundo e sem respiro,
 * e o título "pulava" ao carregar), barra de 5 etapas com círculos de 36 px
 * e as mesmas colunas.
 */
export function OrderPageSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando o pedido</span>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <span className="skeleton mb-5 block h-4 w-28" />
          <span className="skeleton block h-[2rem] w-64 sm:h-10 sm:w-80" />
          <span className="skeleton mt-3 block h-3.5 w-56" />
        </div>
      </div>
      <div className="container-shop grid grid-cols-1 items-start gap-6 py-6 sm:py-8 md:grid-cols-[minmax(0,1fr)_300px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px] imenso:grid-cols-[minmax(0,1fr)_460px]">
        <div className="min-w-0">
          <div className="mb-10 flex items-start">
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} className="flex flex-1 flex-col items-center gap-2">
                <span className="skeleton h-9 w-9 !rounded-full" />
                <span className="skeleton h-2.5 w-12" />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            <span className="skeleton h-[23px] w-16" />
            <div className="border border-mist flex flex-col divide-y divide-mist rounded-2xl">
              {[1, 2].map(i => (
                <div key={i} className="flex items-center gap-4 px-5 py-4">
                  <span className="skeleton h-[60px] w-12 shrink-0 !rounded-lg" />
                  <div className="flex flex-1 flex-col gap-1.5">
                    <span className="skeleton h-4 w-3/4" />
                    <span className="skeleton h-3 w-1/3" />
                  </div>
                  <span className="skeleton h-4 w-16" />
                </div>
              ))}
              <div className="flex justify-between px-5 py-4">
                <span className="skeleton h-4 w-12" />
                <span className="skeleton h-6 w-24" />
              </div>
            </div>
          </div>
        </div>
        {/* Entrega, endereço e pagamento: um cartão com três blocos. */}
        <div className="border border-mist divide-y divide-mist rounded-2xl px-5">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex flex-col gap-2 py-5">
              <span className="skeleton mb-1 h-3 w-20" />
              <span className="skeleton h-3.5 w-full" />
              <span className="skeleton h-3.5 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
