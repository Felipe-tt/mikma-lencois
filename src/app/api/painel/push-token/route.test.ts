import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { pushDeviceKey } from '@/lib/push/pushTokens';

const state = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('@/lib/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'u1', role: 'seller' } }),
  limitPerMinute: async () => null,
}));
vi.mock('@/lib/userDevices', () => ({
  isDeviceId: (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(v),
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW' } }));
vi.mock('@/lib/firebase/admin', () => {
  const docRef = (id: string) => ({
    id,
    set: async (data: Record<string, unknown>) => { state.docs[id] = { ...state.docs[id], ...data }; },
  });
  return {
    adminDb: {
      collection: () => ({
        doc: docRef,
        where: (_f: string, _op: string, uid: string) => ({
          get: async () => ({
            docs: Object.entries(state.docs).filter(([, d]) => d.uid === uid).map(([id, d]) => ({ id, data: () => d })),
          }),
        }),
      }),
      batch: () => {
        const ids: string[] = [];
        return {
          delete: (ref: { id: string }) => { ids.push(ref.id); },
          commit: async () => { for (const id of ids) delete state.docs[id]; },
        };
      },
    },
  };
});

const { POST } = await import('./route');
const TOKEN_CEL = 'token-do-celular-xxxxxxxxxxxx';
const TOKEN_PC = 'token-do-computador-xxxxxxxx';
const register = (token: string, device?: string) => POST(new NextRequest('https://x/api/painel/push-token', {
  method: 'POST',
  body: JSON.stringify({ token }),
  headers: { 'content-type': 'application/json', ...(device ? { cookie: `mikma_dev=${device}` } : {}) },
}));

describe('POST /api/painel/push-token', () => {
  beforeEach(() => { state.docs = {}; });

  it('cada aparelho da pessoa guarda o próprio token', async () => {
    await register(TOKEN_CEL, 'aparelho-celular-1234567890');
    await register(TOKEN_PC, 'aparelho-computador-123456789');
    expect(Object.keys(state.docs).sort()).toEqual([TOKEN_PC, TOKEN_CEL].sort());
    expect(state.docs[TOKEN_CEL].device).toBe(pushDeviceKey('aparelho-celular-1234567890'));
  });

  it('token novo no mesmo aparelho substitui o antigo', async () => {
    await register(TOKEN_CEL, 'aparelho-celular-1234567890');
    await register(TOKEN_PC, 'aparelho-celular-1234567890');
    expect(Object.keys(state.docs)).toEqual([TOKEN_PC]);
  });

  it('sem cookie de aparelho, fica só o último token da pessoa', async () => {
    await register(TOKEN_CEL, 'aparelho-celular-1234567890');
    await register(TOKEN_PC);
    expect(Object.keys(state.docs)).toEqual([TOKEN_PC]);
    expect(state.docs[TOKEN_PC].device).toBeUndefined();
  });
});
