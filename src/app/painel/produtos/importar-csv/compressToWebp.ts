/** Converte qualquer imagem pra WebP no navegador, bem menor que JPEG/PNG
 *  na mesma qualidade visual, então toda imagem de rascunho entra já
 *  otimizada, sem depender de reprocessar no servidor. */
export function compressToWebp(file: File, maxDim = 1600, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas indisponível'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const as = (type: string, onBlob: (b: Blob | null) => void) => canvas.toBlob(onBlob, type, quality);
      as('image/webp', webp => {
        // O Safari não gera WebP e devolve PNG, que o armazenamento recusa.
        if (webp?.type === 'image/webp') return resolve(webp);
        as('image/jpeg', jpeg => (jpeg ? resolve(jpeg) : reject(new Error('Falha ao converter a foto'))));
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não consegui abrir essa imagem'));
    };
    img.src = url;
  });
}
