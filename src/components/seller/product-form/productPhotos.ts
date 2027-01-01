import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';

import { storage } from '@/lib/firebase/storage';

import type { ImgEntry } from './shared';

// Apaga do Storage as fotos tiradas do produto (depois de salvo).
export const deletePhotos = (removedUrls: string[]) =>
  removedUrls.length > 0
    ? Promise.allSettled(
        removedUrls.map(url => {
          try {
            const m = url.match(/\/o\/(.+?)\?/);
            if (!m) return Promise.resolve();
            return deleteObject(ref(storage, decodeURIComponent(m[1])));
          } catch {
            return Promise.resolve();
          }
        }),
      )
    : Promise.resolve();

// Fotos que já subiram neste cadastro: publicar de novo depois de uma falha
// manda só as que faltaram (antes gastava a internet com todas outra vez).
const sent = new WeakMap<Blob, string>();

// Sobe as fotos novas e devolve as URLs na ordem da tela. onProgress conta
// as fotos novas já enviadas (para a tela mostrar "Enviando fotos: 1 de 3").
export function uploadPhotos(images: ImgEntry[], onProgress?: (done: number, total: number) => void) {
  const news = images.filter(img => !img.url && img.blob);
  const total = news.length;
  let done = news.filter(img => sent.has(img.blob!)).length;
  // Depois de uma falha, a que termina atrasada não traz a barra de volta.
  let failed = false;
  if (total > 0) onProgress?.(done, total);
  const now = new Date();
  const folder = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  return Promise.all(
    images.map(async (img, i) => {
      if (img.url) return img.url;
      if (!img.blob) return null;
      const already = sent.get(img.blob);
      if (already) return already;
      let ext = 'jpg';
      if (img.blob.type === 'image/webp') ext = 'webp';
      else if (img.blob.type === 'image/avif') ext = 'avif';
      const fname = `${Date.now()}_${i}.${ext}`;
      const storageRef = ref(storage, `products/${folder}/${fname}`);
      await uploadBytes(storageRef, img.blob, {
        contentType: img.blob.type || 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable',
        customMetadata: { index: String(i) },
      });
      const url = await getDownloadURL(storageRef);
      sent.set(img.blob, url);
      if (!failed) onProgress?.(++done, total);
      return url;
    }),
  ).catch((err: unknown) => {
    failed = true;
    throw err;
  });
}
