import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { conversationDoc, saveOutboundMessage } from '@/lib/email/repository.server';
import { emailEnabled, sendEmail } from '@/lib/email/send';

import { POST } from './route';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: { collection: vi.fn() } }));
vi.mock('@/lib/platform/rateLimit', () => ({
  rateLimit: vi.fn(async () => true),
  rateLimitRetryAfter: vi.fn(() => 60),
}));
vi.mock('@/lib/platform/security', async orig => ({
  ...(await orig<typeof import('@/lib/platform/security')>()),
  verifyAuth: vi.fn(async () => ({ ok: true, decoded: { uid: 'seller-1', role: 'seller' } })),
}));
vi.mock('@/lib/email/repository.server', () => ({
  conversationDoc: vi.fn(),
  saveOutboundMessage: vi.fn(async () => {}),
}));
vi.mock('@/lib/email/send', () => ({ emailEnabled: vi.fn(() => false), sendEmail: vi.fn() }));

const req = (extra: object = {}) =>
  new NextRequest('http://localhost/api/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: 'c1', text: 'Oi', ...extra }),
  });

describe('POST /api/email/send sem envio ligado', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('mostra frase simples à vendedora e deixa o nome da variável só no log', async () => {
    const res = await POST(req());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe('O envio de e-mail não está ligado. Avise quem cuida do site.');
    expect(JSON.stringify(body)).not.toMatch(/RESEND|API_KEY/);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('RESEND_API_KEY'));
  });
});

describe('POST /api/email/send repetido', () => {
  it('manda a chave da tentativa; se só a gravação falha, diz que o e-mail saiu', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(emailEnabled).mockReturnValue(true);
    vi.mocked(conversationDoc).mockReturnValue({
      get: async () => ({ exists: true, data: () => ({ customerEmail: 'cliente@example.com' }) }),
    } as unknown as ReturnType<typeof conversationDoc>);
    vi.mocked(saveOutboundMessage).mockRejectedValueOnce(new Error('banco fora'));
    const sendId = '3f0f4a52-6a0e-4c59-9b7e-1f1d6c0a9b11';
    const res = await POST(req({ sendId }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/^O e-mail saiu/);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `resposta/${sendId}` }));
    expect((await POST(req({ sendId }))).status).toBe(200);
    expect(vi.mocked(saveOutboundMessage).mock.calls.map(c => c[2])).toEqual([sendId, sendId]);
  });
});
