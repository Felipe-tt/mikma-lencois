import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

const { optOutId, unsubscribeToken, readUnsubscribeToken, unsubscribeUrl, unsubscribeHeaders } =
  await import('./unsubscribe');

describe('descadastro: token', () => {
  it('mesmo id para o mesmo e-mail, sem o endereço no link', () => {
    expect(optOutId(' Ana@X.com ')).toBe(optOutId('ana@x.com'));
    const url = unsubscribeUrl('ana@x.com');
    expect(url).toMatch(/^https:\/\//);
    expect(url).not.toContain('ana');
    expect(readUnsubscribeToken(unsubscribeToken('ana@x.com'))).toBe(optOutId('ana@x.com'));
  });

  it('recusa token adulterado ou de outro e-mail', () => {
    const [id, mac] = unsubscribeToken('ana@x.com').split('.');
    const other = unsubscribeToken('bia@x.com').split('.')[1];
    expect(readUnsubscribeToken(`${id}.${other}`)).toBeNull();
    expect(readUnsubscribeToken(`${id}.${mac}x`)).toBeNull();
    expect(readUnsubscribeToken(id)).toBeNull();
    expect(readUnsubscribeToken('')).toBeNull();
    expect(readUnsubscribeToken(`${id}.${mac}.a`)).toBeNull();
  });

  it('cabeçalhos do descadastro em um clique (RFC 8058)', () => {
    const h = unsubscribeHeaders('ana@x.com');
    expect(h['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(h['List-Unsubscribe']).toMatch(/^<https:\/\/[^>]+\/api\/email\/descadastrar\?t=[^>]+>, <mailto:[^>]+>$/);
  });
});
