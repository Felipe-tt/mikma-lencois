/**
 * Linha de ficha: rótulo à esquerda, valor à direita, com fio entre as
 * linhas. Sem valor, a linha não aparece. `mono` é para códigos (id do
 * pedido, da transação), que quebram em qualquer ponto.
 */
export function InfoRow({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-warm py-2.5 last:border-0">
      <span className="shrink-0 text-[15px] text-faint sm:text-[13px]">{label}</span>
      <span
        className={`text-right text-[15px] text-ink sm:text-[14px] ${mono ? 'font-mono text-[13px] break-all sm:text-[12px]' : 'font-medium'}`}
      >
        {value}
      </span>
    </div>
  );
}
