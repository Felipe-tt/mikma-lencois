// Cinco atalhos sem deixar buraco: o último ocupa a linha no tablet; no
// computador, três em cima e dois embaixo.
export const GRADE_ATALHOS =
  'grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 sm:[&>:last-child]:col-span-2 lg:grid-cols-6 lg:[&>*]:col-span-2 lg:[&>:nth-child(n+4)]:col-span-3';

/**
 * Esqueleto da Área do cliente com as mesmas medidas da página pronta
 * (cabeçalho, cartão do pedido, atalhos). O genérico da conta tinha um
 * cabeçalho mais alto e uma fileira de cartões que a página não tem mais:
 * tudo pulava quando os dados chegavam.
 */
export function AccountSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Carregando sua conta</span>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop flex items-center gap-4 py-6 sm:gap-8 sm:py-9">
          <span className="skeleton h-14 w-14 shrink-0 !rounded-full sm:h-20 sm:w-20" />
          <div className="flex min-w-0 flex-col gap-2">
            <span className="skeleton h-2.5 w-24" />
            <span className="skeleton h-8 w-44 sm:h-10 sm:w-60" />
            <span className="skeleton h-3 w-52" />
          </div>
        </div>
      </div>
      <div className="container-shop flex flex-col gap-8 py-6 pb-20 sm:gap-10 sm:py-8">
        <div>
          <span className="skeleton mb-3 block h-[23px] w-48" />
          <span className="skeleton block h-[148px] !rounded-3xl" />
        </div>
        <div className={GRADE_ATALHOS}>
          {[1, 2, 3, 4, 5].map(i => (
            <span key={i} className="skeleton block h-[74px] !rounded-2xl sm:h-[86px]" />
          ))}
        </div>
      </div>
    </div>
  );
}
