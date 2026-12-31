import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pushDeviceKey } from '@/lib/push/pushTokens';

const state = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  uid: 'u1',
}));

vi.mock('@/lib/platform/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: state.uid, role: 'seller' } }),
  limitPerMinute: async () => null,
}));
vi.mock('@/lib/auth/userDevices', () => ({
  isDeviceId: (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(v),
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW' } }));
vi.mock('@/lib/firebase/admin', () => {
  const docRef = (id: string) => ({
    id,
    get: async () => ({ exists: !!state.docs[id], data: () => state.docs[id], ref: docRef(id) }),
    set: async (data: Record<string, unknown>) => {
      state.docs[id] = { ...state.docs[id], ...data };
    },
    delete: async () => {
      delete state.docs[id];
    },
  });
  return {
    adminDb: {
      collection: () => ({
        doc: docRef,
        where: (_f: string, _op: string, uid: string) => ({
          get: async () => ({
            docs: Object.entries(state.docs)
              .filter(([, d]) => d.uid === uid)
              .map(([id, d]) => ({ id, data: () => d })),
          }),
        }),
      }),
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          get: (ref: ReturnType<typeof docRef>) => ref.get(),
          set: (ref: ReturnType<typeof docRef>, data: Record<string, unknown>) => {
            void ref.set(data);
          },
        }),
      batch: () => {
        const ids: string[] = [];
        return {
          delete: (ref: { id: string }) => {
            ids.push(ref.id);
          },
          commit: async () => {
            for (const id of ids) delete state.docs[id];
          },
        };
      },
    },
  };
});

const { POST, DELETE } = await import('./route');
const TOKEN_CEL = 'token-do-celular-xxxxxxxxxxxx';
const TOKEN_PC = 'token-do-computador-xxxxxxxx';
const register = (token: string, device?: string) =>
  POST(
    new NextRequest('https://x/api/painel/push-token', {
      method: 'POST',
      body: JSON.stringify({ token }),
      headers: { 'content-type': 'application/json', ...(device ? { cookie: `mikma_dev=${device}` } : {}) },
    }),
  );

const unregister = (token: string) =>
  DELETE(
    new NextRequest('https://x/api/painel/push-token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
      headers: { 'content-type': 'application/json' },
    }),
  );

describe('POST /api/painel/push-token', () => {
  beforeEach(() => {
    state.docs = {};
    state.uid = 'u1';
  });

  it('recusa token com "/" ou grande demais', async () => {
    expect((await register('aaaaaaaaaa/subcolecao/doc')).status).toBe(400);
    expect((await register('a'.repeat(1025))).status).toBe(400);
    expect((await register('__aaaaaaaaaaaaaaaaaaaaaa__')).status).toBe(400);
    expect((await unregister('aaaaaaaaaa/subcolecao/doc')).status).toBe(400);
    expect(state.docs).toEqual({});
  });

  it('aceita o formato do FCM', async () => {
    const fcm = 'dGVzdGU6APA91bHk_x-yZ:abcDEF0123456789';
    expect((await register(fcm)).status).toBe(200);
    expect(state.docs[fcm].uid).toBe('u1');
  });

  it('só confere: diz se o aparelho está cadastrado para a pessoa, sem gravar', async () => {
    const check = async (token: string) =>
      (
        await POST(
          new NextRequest('https://x/api/painel/push-token', {
            method: 'POST',
            body: JSON.stringify({ token, check: true }),
            headers: { 'content-type': 'application/json' },
          }),
        )
      ).json();
    expect(await check(TOKEN_CEL)).toEqual({ known: false });
    expect(state.docs).toEqual({});
    await register(TOKEN_CEL);
    expect(await check(TOKEN_CEL)).toEqual({ known: true });
    state.uid = 'u2';
    expect(await check(TOKEN_CEL)).toEqual({ known: false });
  });

  it('não toma o token de outra pessoa da equipe em outro aparelho', async () => {
    await register(TOKEN_CEL, 'aparelho-celular-1234567890');
    state.uid = 'u2';
    expect((await register(TOKEN_CEL, 'aparelho-do-colega-123456789')).status).toBe(409);
    expect((await register(TOKEN_CEL)).status).toBe(409);
    expect(state.docs[TOKEN_CEL].uid).toBe('u1');
    // E sem ser dono, também não apaga.
    await unregister(TOKEN_CEL);
    expect(state.docs[TOKEN_CEL].uid).toBe('u1');
  });

  it('no mesmo aparelho, outra pessoa da equipe assume o token', async () => {
    await register(TOKEN_CEL, 'aparelho-celular-1234567890');
    state.uid = 'u2';
    expect((await register(TOKEN_CEL, 'aparelho-celular-1234567890')).status).toBe(200);
    expect(state.docs[TOKEN_CEL].uid).toBe('u2');
  });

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
