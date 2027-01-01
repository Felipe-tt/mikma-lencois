import { describe, expect, it, vi } from 'vitest';

import { uploadPhotos } from './productPhotos';

const uploads: Blob[] = [];
let failing: Blob | null = null;
vi.mock('@/lib/firebase/storage', () => ({ storage: {} }));
vi.mock('firebase/storage', () => ({
  ref: (_s: unknown, path: string) => ({ path }),
  uploadBytes: async (_ref: unknown, blob: Blob) => {
    uploads.push(blob);
    if (blob === failing) throw new Error('sem sinal');
  },
  getDownloadURL: async (r: { path: string }) => `https://fotos/${r.path}`,
  deleteObject: async () => {},
}));

describe('envio das fotos do produto', () => {
  it('uma foto falhou: publicar de novo manda só a que faltou, na mesma ordem', async () => {
    const blobs = [1, 2, 3].map(n => new Blob([String(n)], { type: 'image/webp' }));
    const images = blobs.map(blob => ({ dataUrl: '', blob }));
    failing = blobs[1];
    await expect(uploadPhotos(images)).rejects.toThrow('sem sinal');
    await new Promise(r => setTimeout(r));

    failing = null;
    uploads.length = 0;
    const progress: Array<[number, number]> = [];
    const urls = await uploadPhotos(images, (done, total) => progress.push([done, total]));
    expect(uploads).toEqual([blobs[1]]);
    expect(progress).toEqual([
      [2, 3],
      [3, 3],
    ]);
    expect(urls.map(u => u?.match(/_(\d)\.webp$/)?.[1])).toEqual(['0', '1', '2']);
  });
});
