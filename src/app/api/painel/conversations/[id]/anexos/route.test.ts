import { NextRequest, NextResponse } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { POST } from './route';

let staff = true;
let msg: Record<string, unknown> | undefined;
const update = vi.fn(async () => undefined);
const receivingGet = vi.fn(async () => ({ data: { html: '<p>nota</p>' } }));
const saveInbound = vi.fn();

vi.mock('@/lib/platform/security', () => ({
  requireStaff: async () => (staff ? { uid: 'u1' } : NextResponse.json({ error: 'x' }, { status: 403 })),
  tooManyRequests: () => NextResponse.json({ error: 'x' }, { status: 429 }),
}));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 60 }));
vi.mock('@/lib/email/send', () => ({ getResend: () => ({ emails: { receiving: { get: receivingGet } } }) }));
vi.mock('@/lib/email/inboundAttachments', () => ({ saveInboundAttachments: (...a: unknown[]) => saveInbound(...a) }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: () => ({
        collection: () => ({
          doc: () => ({
            get: async () => ({ exists: !!msg, data: () => msg }),
            update,
          }),
        }),
      }),
    }),
  },
}));

const call = (body: unknown) =>
  POST(
    new NextRequest('https://mikma.com.br/api/painel/conversations/andrei@terra.com.br/anexos', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'andrei@terra.com.br' }) },
  );

describe('POST /api/painel/conversations/[id]/anexos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    staff = true;
    msg = { direction: 'inbound', attachments: [] };
  });

  it('busca e grava os anexos de um e-mail recebido sem eles', async () => {
    const att = {
      filename: 'nota.xml',
      contentType: 'application/xml',
      path: 'email-attachments/em_1/1_nota.xml',
      isImage: false,
    };
    saveInbound.mockResolvedValue({ ok: true, attachments: [att] });
    const res = await call({ messageId: 'em_1' });
    expect(await res.json()).toEqual({ count: 1 });
    expect(saveInbound).toHaveBeenCalledWith(expect.anything(), 'em_1', '<p>nota</p>');
    expect(update).toHaveBeenCalledWith({ attachments: [att] });
  });

  it('e-mail sem anexo: responde 0 e não grava', async () => {
    saveInbound.mockResolvedValue({ ok: true, attachments: [] });
    expect(await (await call({ messageId: 'em_1' })).json()).toEqual({ count: 0 });
    expect(update).not.toHaveBeenCalled();
  });

  it('não mexe em mensagem enviada nem em quem não é da equipe', async () => {
    msg = { direction: 'outbound', attachments: [] };
    expect((await call({ messageId: 'em_1' })).status).toBe(404);
    staff = false;
    expect((await call({ messageId: 'em_1' })).status).toBe(403);
    expect(saveInbound).not.toHaveBeenCalled();
  });

  it('id inválido dá 400; falha no Resend dá 502', async () => {
    expect((await call({ messageId: '../x' })).status).toBe(400);
    saveInbound.mockResolvedValue({ ok: false, attachments: [] });
    expect((await call({ messageId: 'em_1' })).status).toBe(502);
  });

  it('corpo grande demais dá 400 sem consultar o banco nem o Resend', async () => {
    const res = await call({ messageId: 'em_1', lixo: 'x'.repeat(5000) });
    expect(res.status).toBe(400);
    expect(receivingGet).not.toHaveBeenCalled();
  });
});
