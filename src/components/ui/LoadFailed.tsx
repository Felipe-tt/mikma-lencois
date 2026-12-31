/**
 * No lugar do conteúdo que não veio. Falha de leitura não é "você não tem
 * nada": quem acabou de comprar lia "nenhum pedido" e se assustava.
 */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="border flex flex-col items-start gap-3 rounded-2xl border-dashed border-mist-d px-5 py-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-[13.5px] leading-relaxed text-mid">
        Não deu para carregar {what}. Confira a internet e tente de novo.
      </p>
      <button type="button" onClick={onRetry} className="btn-outline shrink-0">
        Tentar de novo
      </button>
    </div>
  );
}
