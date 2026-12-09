import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const receivingGet = vi.fn();
const msgExists = vi.fn();

vi.mock('svix', () => ({ Webhook: class { verify() { return undefined; } } }));
vi.mock('@/lib/email', () => ({
  getResend: () => ({ emails: { receiving: { get: receivingGet, attachments: { list: vi.fn(async () => ({ data: { data: [] } })) } } } }),
}));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 60 }));
vi.mock('@/lib/firebase/admin', () => ({
  adminStorage: { bucket: vi.fn() },
  adminDb: {
    collection: () => ({
      doc: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: msgExists() }) }) }) }),
    }),
    runTransaction: vi.fn(),
  },
}));

import { POST } from './route';

function request() {
  const body = JSON.stringify({
    type: 'email.received',
    created_at: '2026-12-04T12:00:00Z',
    data: { email_id: 'em_1', from: 'Ana <ana@example.com>', to: ['contato@mikma.com.br'], subject: 'Oi' },
  });
  return new NextRequest('https://mikma.com.br/api/email/inbound', {
    method: 'POST',
    body,
    headers: { 'svix-id': 'x', 'svix-timestamp': '1', 'svix-signature': 'v1,x' },
  });
}

describe('POST /api/email/inbound', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_WEBHOOK_SECRET = 'whsec_test';
  });

  it('reenvio de um e-mail já gravado não busca nem grava de novo', async () => {
    msgExists.mockReturnValue(true);
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, duplicate: true });
    expect(receivingGet).not.toHaveBeenCalled();
  });
});
