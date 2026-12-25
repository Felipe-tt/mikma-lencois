import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {}, adminStorage: {} }));
const { isUberImageUrl, sniffImage, proofImages } = await import('./uberProof');

describe('isUberImageUrl', () => {
  it('aceita só HTTPS da Uber', () => {
    expect(isUberImageUrl('https://tb-static.uber.com/prod/file-upload/x')).toBe(true);
    expect(isUberImageUrl('http://tb-static.uber.com/x')).toBe(false);
    expect(isUberImageUrl('https://uber.com.evil.io/x')).toBe(false);
    expect(isUberImageUrl('https://eviluber.com/x')).toBe(false);
    expect(isUberImageUrl('https://a@tb-static.uber.com/x')).toBe(false);
    expect(isUberImageUrl('https://tb-static.uber.com:8443/x')).toBe(false);
    expect(isUberImageUrl(42)).toBe(false);
  });
});

describe('sniffImage', () => {
  it('reconhece PNG, JPEG e WebP pelos bytes', () => {
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(Buffer.from('<html>'))).toBeNull();
  });
});

describe('proofImages', () => {
  it('pega foto, assinatura e nome de quem assinou', () => {
    expect(
      proofImages({
        picture: { image_url: 'https://tb-static.uber.com/a' },
        signature: { image_url: 'https://tb-static.uber.com/b', signer_name: ' Sam ' },
      }),
    ).toEqual({
      picture: 'https://tb-static.uber.com/a',
      signature: 'https://tb-static.uber.com/b',
      signerName: 'Sam',
    });
  });
  it('aceita o nome do guia (signature_proof) e ignora URL de fora', () => {
    expect(
      proofImages({
        picture: { image_url: 'https://evil.io/a' },
        signature_proof: { image_url: 'https://tb-static.uber.com/b' },
      }),
    ).toEqual({ signature: 'https://tb-static.uber.com/b' });
  });
  it('sem verificação, nada', () => {
    expect(proofImages(undefined)).toEqual({});
  });
});
