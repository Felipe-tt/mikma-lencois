import { getImageProps } from 'next/image';

const PHONE = '(max-width: 639.98px)';
const WIDE = '(min-width: 640px)';

/**
 * Foto da capa da home. No celular a área é em pé e a foto deitada chegava
 * esticada, sem nitidez: ali entra um recorte vertical da mesma foto, no
 * mesmo enquadramento e com o mesmo peso.
 */
export function HeroPhoto() {
  // É o maior elemento da primeira tela (o LCP do Google): sem a prioridade o
  // navegador baixava a foto junto das dos produtos, que ficam abaixo.
  const common = {
    alt: 'Quarto com cama arrumada com lençóis claros e a placa Mikma Lençóis na parede',
    fill: true,
    loading: 'eager',
    fetchPriority: 'high',
  } as const;
  // 155vw: a altura da capa manda, e o recorte fica mais largo que a tela.
  const phone = getImageProps({ ...common, src: '/hero-mikma-celular.jpg', sizes: '155vw' }).props;
  const wide = getImageProps({ ...common, src: '/hero-mikma.jpg', sizes: '100vw' }).props;
  return (
    <>
      <link
        rel="preload"
        as="image"
        media={PHONE}
        imageSrcSet={phone.srcSet}
        imageSizes={phone.sizes}
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        media={WIDE}
        imageSrcSet={wide.srcSet}
        imageSizes={wide.sizes}
        fetchPriority="high"
      />
      <picture>
        <source media={PHONE} srcSet={phone.srcSet} sizes={phone.sizes} />
        <img
          {...wide}
          alt={common.alt}
          className="-z-10 object-cover object-[50%_35%] sm:object-[55%_40%] amplo:object-[55%_14%]"
        />
      </picture>
    </>
  );
}
