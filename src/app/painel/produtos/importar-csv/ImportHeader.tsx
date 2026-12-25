import Link from 'next/link';

import { IconArrowRight } from '@/components/ui/Icon';

// Título da tela e o atalho de volta para os produtos. O "Voltar" fica em
// cima do título: ao lado, espremia o título em duas linhas no celular.
export function ImportHeader() {
  return (
    <div className="mb-6">
      <Link
        href="/painel/produtos"
        className="-ml-2 mb-1 inline-flex min-h-12 items-center gap-2 px-2 text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:min-h-10 sm:text-[13px]"
      >
        <IconArrowRight size={15} className="rotate-180" /> Voltar aos produtos
      </Link>
      <h1 className="font-display text-2xl font-normal text-ink">Importar planilha de produtos</h1>
      <p className="mt-1 max-w-2xl text-[15px] text-mid sm:text-[13px]">
        Cadastre vários produtos de uma vez a partir de uma planilha. Eles ficam guardados aqui como rascunho e só
        aparecem na loja depois que você colocar as fotos e tocar em Publicar.
      </p>
    </div>
  );
}
