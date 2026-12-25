import { describe, it, expect, vi, beforeEach } from 'vitest';

import { callApi } from './callApi';

const current: { user: { getIdToken: () => Promise<string> } | null } = { user: null };
vi.mock('@/lib/firebase/client', () => ({
  auth: {
    get currentUser() {
      return current.user;
    },
  },
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

describe('callApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    current.user = { getIdToken: async () => 'tok' };
  });

  it('sem login lança erro sem chamar a rede', async () => {
    current.user = null;
    await expect(callApi('/api/x')).rejects.toThrow('Sua sessão expirou');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET sem corpo manda só o token', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ a: 1 }), { status: 200 }));
    const { res, data } = await callApi<{ a: number }>('/api/x');
    expect(res.ok).toBe(true);
    expect(data.a).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/x', { method: 'GET', headers: { Authorization: 'Bearer tok' } });
  });

  it('POST com corpo manda JSON', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await callApi('/api/x', { method: 'POST', body: { n: 2 } });
    expect(fetchMock).toHaveBeenCalledWith('/api/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
      body: '{"n":2}',
    });
  });

  it('resposta que não é JSON vira objeto vazio', async () => {
    fetchMock.mockResolvedValue(new Response('<html>502</html>', { status: 502 }));
    const { res, data } = await callApi('/api/x', { method: 'DELETE' });
    expect(res.status).toBe(502);
    expect(data).toEqual({});
  });
});
