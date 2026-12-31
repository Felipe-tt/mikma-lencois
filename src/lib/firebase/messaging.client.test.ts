import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { disablePush, keepPush, pushOffAfterLogout, PUSH_OFF_KEY } from './messaging.client';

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

let store: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

function browser(permission: NotificationPermission, scriptURL = 'https://loja.test/firebase-messaging-sw.js') {
  vi.stubGlobal('window', { Notification: { permission } });
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission });
  vi.stubGlobal('navigator', {
    serviceWorker: { getRegistration: async () => ({ active: { scriptURL } }), register: async () => ({}) },
  });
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

describe('keepPush (aviso de pedido deste aparelho)', () => {
  const bodies = () => fetchMock.mock.calls.map(c => JSON.parse((c[1] as RequestInit).body as string));
  const id = async () => 'id-token';

  it('aparelho conhecido: só confere, sem trocar o token', async () => {
    browser('granted');
    fetchMock.mockResolvedValue(Response.json({ known: true }));
    expect(await keepPush(id)).toBe('on');
    expect(bodies()).toEqual([{ token: 'tok_aparelho_compartilhado_123456', check: true }]);
    expect(fcm.deleteToken).not.toHaveBeenCalled();
  });

  it('servidor não conhece mais: descarta o token e cadastra um novo', async () => {
    browser('granted');
    fetchMock.mockResolvedValueOnce(Response.json({ known: false })).mockResolvedValueOnce(Response.json({ ok: true }));
    expect(await keepPush(id)).toBe('on');
    expect(fcm.deleteToken).toHaveBeenCalledTimes(1);
    expect(bodies()[1]).toEqual({ token: 'tok_aparelho_compartilhado_123456' });
  });

  it('sem conexão não diz que está ligado', async () => {
    browser('granted');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await keepPush(id)).toBe('failed');
  });

  it('sem permissão, ou desligado ao sair da conta, não liga sozinho', async () => {
    browser('default');
    expect(await keepPush(id)).toBe('off');
    browser('granted');
    store.set(PUSH_OFF_KEY, '1');
    expect(await keepPush(id)).toBe('off');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
