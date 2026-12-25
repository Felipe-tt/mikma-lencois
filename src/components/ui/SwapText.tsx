/**
 * Texto de botão que troca no lugar ("Copiar" -> "Copiado"): as opções
 * ficam empilhadas na mesma célula e só a atual aparece, num cross-fade de
 * 150 ms. O botão fica com a largura da maior opção, então não encolhe nem
 * cresce na troca (antes o texto pulava e o botão mudava de tamanho).
 * As opções escondidas ficam fora do leitor de tela.
 */
export function SwapText({ show, options }: { show: string; options: readonly string[] }) {
  return (
    <span className="inline-grid">
      {options.map(o => (
        <span
          key={o}
          aria-hidden={o !== show || undefined}
          className={`col-start-1 row-start-1 transition-opacity duration-150 ease-out motion-reduce:transition-none ${o === show ? 'opacity-100' : 'opacity-0'}`}
        >
          {o}
        </span>
      ))}
    </span>
  );
}
