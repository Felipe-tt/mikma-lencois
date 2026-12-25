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

// Sobe as fotos novas e devolve as URLs na ordem da tela.
export function uploadPhotos(images: ImgEntry[]) {
  const now = new Date();
  const folder = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  return Promise.all(
    images.map(async (img, i) => {
      if (img.url) return img.url;
      if (!img.blob) return null;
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
      return getDownloadURL(storageRef);
    }),
  );
}
