import { IconCheck } from '@/components/ui/Icon';

import type { ProductFormModel } from './productForm';

// Tela de sucesso do produto novo: cadastrar outro, mandar no WhatsApp ou ver na loja.
export function ProductCreated({ f }: { f: ProductFormModel }) {
  const { router, created, startAnother } = f;
  if (!created) return null;
  const storeUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/produtos/${created.id}`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${created.name}\n${storeUrl}`)}`;
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-4 pt-6 pb-24 text-center sm:px-0">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-clay/10 text-clay motion-safe:animate-scale-in">
        <IconCheck size={30} strokeWidth={2.5} strokeLinecap="butt" strokeLinejoin="miter" />
      </div>
      <div>
        <h2 className="font-display text-2xl text-ink">{created.active ? 'Produto publicado!' : 'Produto salvo!'}</h2>
        <p className="mt-1.5 text-[15px] text-mid sm:text-[13.5px]">
          {created.active ? (
            <>&ldquo;{created.name}&rdquo; já aparece na loja.</>
          ) : (
            <>&ldquo;{created.name}&rdquo; ficou escondido. Para mostrar na loja, abra o produto em Produtos.</>
          )}
        </p>
      </div>
      <div className="flex w-full flex-col gap-2.5">
        <button onClick={startAnother} className="btn-primary w-full py-3.5 text-[15px]">
          Cadastrar outro parecido
        </button>
        {created.active && (
          <>
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-mist w-full rounded-xl py-3.5 text-[15px] font-medium text-ink transition-colors hover:bg-warm"
            >
              Mandar no WhatsApp
            </a>
            <a
              href={`/produtos/${created.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-mist w-full rounded-xl py-3.5 text-[15px] font-medium text-ink transition-colors hover:bg-warm"
            >
              Ver na loja
            </a>
          </>
        )}
        <button
          onClick={() => router.push('/painel/produtos')}
          className="w-full py-3 text-[15px] font-medium text-mid hover:text-ink sm:text-[14px]"
        >
          Voltar para Produtos
        </button>
      </div>
    </div>
  );
}
