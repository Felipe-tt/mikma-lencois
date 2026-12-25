import Image from 'next/image';

// Fotos do Storage da loja: o mesmo endereço que o next.config libera para
// otimizar. Qualquer outro endereço o next/image recusaria e quebraria a
// página, então vai como <img> comum.
const STORAGE =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/mikma-lencois\.(firebasestorage\.app|appspot\.com)\/o\//;

/**
 * Miniatura de produto que preenche a caixa onde está (a caixa precisa de
 * tamanho e position relative). A foto do Storage chega já no tamanho da
 * miniatura, em WebP, em vez da foto original inteira.
 */
export function Thumb({
  src,
  alt = '',
  sizes = '64px',
  className = 'object-cover',
}: {
  src: string;
  alt?: string;
  sizes?: string;
  className?: string;
}) {
  if (!STORAGE.test(src)) {
    return (
      <img
        src={src}
        alt={alt}
        className={`absolute inset-0 h-full w-full ${className}`}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return <Image src={src} alt={alt} fill sizes={sizes} className={className} />;
}
