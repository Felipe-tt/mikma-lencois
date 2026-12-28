import { Moldura } from './Moldura';

/**
 * Enquanto a rota carrega: a mesma moldura (barra, tecido, etiqueta) e o
 * lugar do título, para nada pular quando a página chega.
 */
export function Carregando() {
  return (
    <Moldura>
      <div role="status" aria-label="Carregando" className="flex flex-col gap-3">
        <span aria-hidden="true" className="aut-esboco h-11 w-[78%]" />
        <span aria-hidden="true" className="aut-esboco h-11 w-[56%]" />
        <span aria-hidden="true" className="aut-esboco mt-8 h-14 w-full" />
      </div>
    </Moldura>
  );
}
