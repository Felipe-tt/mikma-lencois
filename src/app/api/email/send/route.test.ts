import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: { collection: vi.fn() } }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: vi.fn(() => 60) }));
vi.mock('@/lib/security', async orig => ({
  ...(await orig<typeof import('@/lib/security')>()),
  verifyAuth: vi.fn(async () => ({ ok: true, decoded: { uid: 'seller-1', role: 'seller' } })),
}));
vi.mock('@/lib/email', () => ({ emailEnabled: vi.fn(() => false), sendEmail: vi.fn() }));

import { POST } from './route';

const req = () =>
  new NextRequest('http://localhost/api/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: 'c1', text: 'Oi' }),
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
