import { createCipheriv, hkdfSync, randomBytes } from 'crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);

const { resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { loadCertificate } = await import('./certificate');

const SECRET = 'segredo-de-teste-do-certificado';

/** Mesmo formato do seal() de certificate.ts: iv.tag.dados em base64. */
function sealed(data: Buffer, tagBytes = 16): string {
  const key = Buffer.from(hkdfSync('sha256', SECRET, 'mikma-nfe', 'certificado-a1', 32));
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(data), c.final()]);
  return [iv, c.getAuthTag().subarray(0, tagBytes), enc].map(b => b.toString('base64')).join('.');
}

const info = { subject: 'Loja', cnpj: '00000000000000', validFrom: '', validTo: '' };

describe('certificado A1 guardado', () => {
  beforeEach(() => {
    resetDb();
    process.env.STAFF_SESSION_SECRET = SECRET;
  });

  it('abre o que foi guardado', async () => {
    seed('secureConfig/nfeCert', { pfx: sealed(Buffer.from('pfx')), password: sealed(Buffer.from('senha')), info });
    const cert = await loadCertificate();
    expect(cert?.pfx.toString()).toBe('pfx');
    expect(cert?.password).toBe('senha');
  });

  it('tag cortada é recusada (sem authTagLength o Node aceitava 4 bytes)', async () => {
    seed('secureConfig/nfeCert', { pfx: sealed(Buffer.from('pfx'), 4), password: sealed(Buffer.from('senha')), info });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadCertificate()).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
