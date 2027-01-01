import { IconCamera, IconX } from '@/components/ui/Icon';

import type { ProductFormModel } from './productForm';

// Fotos do produto: miniaturas, capa e o botão de tirar foto.
export function ProductPhotosField({ f }: { f: ProductFormModel }) {
  const { images, setShowCamera, removeImage, makeCover, fieldErr, photosNotKept } = f;
  return (
    <>
      {/* Celular: três por linha, com "Usar de capa" em letra de ler
                embaixo da foto (em cima dela, em 10px, não dava para ler nem
                acertar). Computador: miniaturas pequenas lado a lado. */}
      <div className={images.length === 0 ? '' : 'grid grid-cols-3 gap-x-2 gap-y-3 sm:flex sm:flex-wrap sm:gap-2'}>
        {images.map((img, i) => (
          <div key={i} className="group relative flex flex-col gap-1 sm:w-20">
            <img
              src={img.dataUrl}
              alt=""
              className="border border-mist aspect-square w-full rounded-xl object-cover sm:h-20"
            />
            {i === 0 ? (
              <span className="flex min-h-12 items-center justify-center text-sm font-semibold text-ink sm:min-h-0 sm:text-[12px]">
                Capa
              </span>
            ) : (
              <button
                type="button"
                onClick={() => makeCover(i)}
                aria-label={`Usar de capa (foto ${i + 1})`}
                className="min-h-12 rounded-lg px-1 text-[15px] leading-tight font-semibold text-clay transition-colors hover:bg-clay/10 hover:text-clay-d sm:min-h-0 sm:py-1 sm:text-[12px]"
                title="Usar esta foto de capa"
              >
                Usar de capa
              </button>
            )}
            {/* Dentro do canto da foto, discreto; vira vermelho só no
                      hover/toque. Antes era um círculo vermelho grande vazando
                      pra fora da miniatura e cobrindo a vizinha. */}
            <button
              type="button"
              onClick={() => removeImage(i)}
              className="group/rm absolute top-0 right-0 flex h-12 w-12 items-center justify-center"
              aria-label={`Remover a foto ${i + 1}`}
            >
              {/* Círculo de 28px, área de toque de 40px. */}
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-[background-color,transform] duration-150 group-hover/rm:bg-red-600 group-active/rm:scale-90">
                <IconX size={13} strokeWidth={2.5} strokeLinecap="butt" strokeLinejoin="miter" />
              </span>
            </button>
          </div>
        ))}

        <button
          id={f.fid('fotos')}
          type="button"
          onClick={() => setShowCamera(true)}
          className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-clay/40 text-clay-d transition-colors hover:border-clay dark:text-clay ${images.length === 0 ? 'h-32 w-full bg-clay/[0.04]' : 'aspect-square w-full sm:h-20 sm:w-20'}`}
        >
          <IconCamera size={images.length === 0 ? 30 : 22} strokeWidth={1.6} strokeLinejoin="miter" />
          <span
            className={
              images.length === 0
                ? 'text-[15px] font-semibold'
                : 'text-[15px] font-semibold sm:text-[12px] sm:font-medium'
            }
          >
            {images.length > 0 ? 'Mais fotos' : 'Tirar ou escolher foto'}
          </span>
        </button>
      </div>
      {fieldErr('fotos')}
      {photosNotKept && images.length > 0 && (
        <p role="status" className="mt-2 text-[15px] leading-relaxed text-mid sm:text-[12px]">
          São muitas fotos para este aparelho guardar. Publique antes de sair, ou elas se perdem.
        </p>
      )}
    </>
  );
}
