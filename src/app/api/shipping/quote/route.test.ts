import { NextRequest } from 'next/server';
import { describe, it, expect, vi } from 'vitest';

import { POST } from './route';

vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {
    verifyIdToken: async () => {
      throw new Error('auth/id-token-expired');
    },
  },
  adminDb: {},
}));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));

describe('shipping/quote', () => {
  it('token vencido responde 401, não 500', async () => {
    const req = new NextRequest('https://mikma.com.br/api/shipping/quote', {
      method: 'POST',
      headers: { Authorization: 'Bearer velho', 'Content-Type': 'application/json' },
      body: JSON.stringify({ destCep: '01001000' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });
});
