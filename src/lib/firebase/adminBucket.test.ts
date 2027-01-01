import { generateKeyPairSync } from 'node:crypto';

import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(getApps().map(deleteApp));
});

describe('bucket das fotos', () => {
  it('funciona mesmo com a sincronia do cache abrindo o app dela primeiro', async () => {
    vi.stubEnv('NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET', 'loja-teste.appspot.com');
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    vi.stubEnv('FIREBASE_PROJECT_ID', 'loja-teste');
    vi.stubEnv('FIREBASE_CLIENT_EMAIL', 'teste@loja-teste.iam.gserviceaccount.com');
    vi.stubEnv('FIREBASE_PRIVATE_KEY', key.export({ type: 'pkcs8', format: 'pem' }).toString());
    initializeApp({ projectId: 'loja-teste' }, 'cache-tags');
    const { adminStorage } = await import('./admin');
    expect(adminStorage.bucket().name).toBe('loja-teste.appspot.com');
  });
});
