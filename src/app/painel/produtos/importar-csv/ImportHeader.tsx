import Link from 'next/link';

// Título da tela e o atalho de volta para os produtos.
export function ImportHeader() {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-normal text-ink">Importar catálogo de um CSV</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-faint sm:text-[13px]">
          Suba qualquer CSV (nome/categoria, tamanho, cor, preço...), revise e edite as linhas, e salve como rascunho.
          Rascunhos ficam guardados aqui, não viram produto na loja até você adicionar as fotos e clicar em publicar.
        </p>
      </div>
      <Link
        href="/painel/produtos"
        className="inline-flex min-h-11 shrink-0 items-center text-[15px] font-semibold whitespace-nowrap text-mid hover:text-ink sm:text-[12px]"
      >
        Voltar
      </Link>
    </div>
  );
}
