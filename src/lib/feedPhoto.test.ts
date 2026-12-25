import { describe, expect, it, vi } from 'vitest';

import { feedPhoto, fetchFeedPhoto, isFeedPhotoUrl } from './feedPhoto';

describe('feedPhoto', () => {
  it('converte cada foto uma vez só, mesmo com pedidos juntos', async () => {
    const run = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const [a, b] = await Promise.all([feedPhoto('https://x/a.jpg', run), feedPhoto('https://x/a.jpg', run)]);
    const c = await feedPhoto('https://x/a.jpg', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(a).toEqual(new Uint8Array([1, 2, 3]));
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('falha devolve null e não fica guardada', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = vi.fn(async (): Promise<Uint8Array | null> => {
      throw new Error('foto corrompida');
    });
    expect(await feedPhoto('https://x/b.jpg', bad)).toBeNull();
    await Promise.resolve();
    const good = vi.fn(async () => new Uint8Array([9]));
    expect(await feedPhoto('https://x/b.jpg', good)).toEqual(new Uint8Array([9]));
    expect(good).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
});

describe('fetchFeedPhoto', () => {
  const STORAGE =
    'https://firebasestorage.googleapis.com/v0/b/mikma-lencois.firebasestorage.app/o/products%2Fa.webp?alt=media';

  it('aceita só o site e o bucket da loja', () => {
    expect(isFeedPhotoUrl('https://mikma.com.br/hero-mikma.jpg')).toBe(true);
    expect(isFeedPhotoUrl(STORAGE)).toBe(true);
    for (const bad of [
      'http://169.254.169.254/computeMetadata/v1/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://mikma.com.br/a.jpg',
      'https://mikma.com.br:8443/a.jpg',
      'https://user@mikma.com.br/a.jpg',
      'https://mikma.com.br.evil.example/a.jpg',
      'https://firebasestorage.googleapis.com/v0/b/outro-bucket/o/a.webp',
      'https://evil.example/a.jpg',
      'nada',
    ]) {
      expect(isFeedPhotoUrl(bad), bad).toBe(false);
    }
  });

  it('não busca endereço fora da lista', async () => {
    const doFetch = vi.fn(async () => new Response('x'));
    expect(await fetchFeedPhoto('http://169.254.169.254/latest/meta-data/', doFetch)).toBeNull();
    expect(doFetch).not.toHaveBeenCalled();
  });

  it('não segue redirecionamento para fora da lista', async () => {
    const doFetch = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/interno' } }),
    );
    expect(await fetchFeedPhoto('https://mikma.com.br/a.jpg', doFetch)).toBeNull();
    expect(doFetch).toHaveBeenCalledTimes(1);
    expect(doFetch.mock.calls[0]).toEqual([
      'https://mikma.com.br/a.jpg',
      expect.objectContaining({ redirect: 'manual' }),
    ]);
  });

  it('segue redirecionamento dentro do site', async () => {
    const doFetch = vi.fn(async (url: string | URL | Request) =>
      String(url) === 'https://mikma.com.br/a.jpg'
        ? new Response(null, { status: 301, headers: { location: 'https://www.mikma.com.br/a.jpg' } })
        : new Response('foto'),
    );
    const res = await fetchFeedPhoto('https://mikma.com.br/a.jpg', doFetch as typeof fetch);
    expect(await res?.text()).toBe('foto');
    expect(doFetch).toHaveBeenCalledTimes(2);
  });
});
