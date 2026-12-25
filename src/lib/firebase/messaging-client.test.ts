import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fcm = vi.hoisted(() => ({
  getToken: vi.fn(async () => 'tok_aparelho_compartilhado_123456'),
  deleteToken: vi.fn(async () => true),
}));
vi.mock('firebase/messaging', () => ({
  getMessaging: () => ({}),
  isSupported: async () => true,
  getToken: fcm.getToken,
  deleteToken: fcm.deleteToken,
}));
vi.mock('@/lib/firebase/client', () => ({ default: {} }));

import { disablePush, pushOffAfterLogout, PUSH_OFF_KEY } from './messaging-client';

let store: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

function browser(permission: NotificationPermission, scriptURL = 'https://loja.test/firebase-messaging-sw.js') {
  vi.stubGlobal('window', { Notification: { permission } });
  vi.stubGlobal('Notification', { permission });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: { scriptURL } }) } });
}

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  });
  fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
  fcm.getToken.mockClear();
  fcm.deleteToken.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('disablePush (saída da conta da equipe)', () => {
  it('apaga o token deste navegador no servidor e no FCM e marca para oferecer de novo', async () => {
    browser('granted');
    await disablePush(async () => 'id-token');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/painel/push-token');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string)).toEqual({ token: 'tok_aparelho_compartilhado_123456' });
    expect(fcm.deleteToken).toHaveBeenCalledTimes(1);
    expect(store.get(PUSH_OFF_KEY)).toBe('1');
    expect(pushOffAfterLogout()).toBe(true);
  });

  it('sem permissão concedida não faz nada (nem cria token novo)', async () => {
    browser('default');
    await disablePush(async () => 'id-token');
    expect(fcm.getToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pushOffAfterLogout()).toBe(false);
  });

  it('sem o service worker de push registrado não faz nada', async () => {
    browser('granted', 'https://loja.test/outro-sw.js');
    await disablePush(async () => 'id-token');
    expect(fcm.getToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha no servidor não impede apagar no FCM', async () => {
    browser('granted');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await disablePush(async () => 'id-token');
    expect(fcm.deleteToken).toHaveBeenCalledTimes(1);
  });
});
