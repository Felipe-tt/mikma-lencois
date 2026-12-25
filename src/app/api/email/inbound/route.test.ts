import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { paths, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';

const receivingGet = vi.fn();
const notifySeller = vi.fn(async (..._a: unknown[]) => {});

vi.mock('svix', () => ({
  Webhook: class {
    verify() {
      return undefined;
    }
  },
}));
vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/email', () => ({ getResend: () => ({ emails: { receiving: { get: receivingGet } } }) }));
vi.mock('@/lib/email/inboundAttachments', () => ({ saveInboundAttachments: async () => ({ attachments: [] }) }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60 }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller }));

const { POST } = await import('./route');

const CONV = 'conversations/ana@example.com';

function request(emailId = 'em_1', from = 'Ana <ana@example.com>') {
  const body = JSON.stringify({
    type: 'email.received',
    created_at: '2026-12-04T12:00:00Z',
    data: { email_id: emailId, from, to: ['contato@mikma.com.br'], subject: 'Oi' },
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
    resetDb();
    vi.mocked(rateLimit).mockResolvedValue(true);
    process.env.RESEND_WEBHOOK_SECRET = 'whsec_test';
    receivingGet.mockResolvedValue({ data: { text: 'Quando chega?', html: '', subject: 'Oi' }, error: null });
  });

  it('reenvio de um e-mail já gravado não busca nem grava de novo', async () => {
    seed(`${CONV}/messages/em_1`, { direction: 'inbound' });
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, duplicate: true });
    expect(receivingGet).not.toHaveBeenCalled();
  });

  it('mensagem nova avisa a equipe (push e sino), sem o e-mail do cliente no texto', async () => {
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(read(CONV)).toMatchObject({ unread: true, customerEmail: 'ana@example.com' });
    expect(notifySeller).toHaveBeenCalledTimes(1);
    const push = notifySeller.mock.calls[0][0] as { title: string; body: string; url: string };
    expect(push.url).toBe('/painel/mensagens?c=ana%40example.com');
    expect(`${push.title} ${push.body}`).not.toContain('ana');
    expect(paths('notifications/seller/items/')).toHaveLength(1);
  });

  it('conversa já não lida não avisa de novo a cada e-mail', async () => {
    seed(CONV, { customerEmail: 'ana@example.com', unread: true });
    await POST(request('em_2'));
    expect(read(`${CONV}/messages/em_2`)).toBeDefined();
    expect(notifySeller).not.toHaveBeenCalled();
    expect(paths('notifications/seller/items/')).toHaveLength(0);
  });

  it('remetente acima do limite: ignora sem buscar nem gravar (200, sem reenvio)', async () => {
    vi.mocked(rateLimit).mockImplementation(async (key: string) => !key.startsWith('email-inbound-from:'));
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ignored: 'rate' });
    expect(receivingGet).not.toHaveBeenCalled();
    expect(read(CONV)).toBeUndefined();
    // A chave não leva o endereço do cliente.
    const keys = vi.mocked(rateLimit).mock.calls.map(c => c[0]);
    expect(keys.some(k => k.includes('ana@'))).toBe(false);
  });

  it('assunto e nome gigantes são cortados', async () => {
    receivingGet.mockResolvedValue({ data: { text: 'x', html: '', subject: 'A'.repeat(5000) }, error: null });
    await POST(request('em_3', `${'N'.repeat(900)} <ana@example.com>`));
    expect(String(read(`${CONV}/messages/em_3`)?.subject)).toHaveLength(300);
    expect(String(read(CONV)?.customerName)).toHaveLength(200);
  });

  it('From forjado (DMARC fail): marca a mensagem e não troca o nome do cliente', async () => {
    seed(CONV, { customerEmail: 'ana@example.com', customerName: 'Ana' });
    receivingGet.mockResolvedValue({
      data: {
        text: 'Troque o Pix do reembolso',
        html: '',
        subject: 'Oi',
        headers: {
          'Authentication-Results': 'mx; spf=fail smtp.mailfrom=example.com; dmarc=fail header.from=example.com',
        },
      },
      error: null,
    });
    await POST(request('em_4', 'Golpista <ana@example.com>'));
    expect(read(`${CONV}/messages/em_4`)).toMatchObject({ senderAuth: 'fail' });
    expect(read(CONV)?.customerName).toBe('Ana');
  });

  it('remetente autenticado: marca pass e atualiza o nome', async () => {
    seed(CONV, { customerEmail: 'ana@example.com', customerName: 'Ana' });
    receivingGet.mockResolvedValue({
      data: {
        text: 'Oi',
        html: '',
        subject: 'Oi',
        headers: { 'Authentication-Results': 'mx; dkim=pass header.d=example.com; dmarc=pass header.from=example.com' },
      },
      error: null,
    });
    await POST(request('em_5', 'Ana Souza <ana@example.com>'));
    expect(read(`${CONV}/messages/em_5`)).toMatchObject({ senderAuth: 'pass' });
    expect(read(CONV)?.customerName).toBe('Ana Souza');
  });

  it('sem resultado de autenticação: marca none e não troca nome já existente', async () => {
    seed(CONV, { customerEmail: 'ana@example.com', customerName: 'Ana' });
    await POST(request('em_6', 'Outro <ana@example.com>'));
    expect(read(`${CONV}/messages/em_6`)).toMatchObject({ senderAuth: 'none' });
    expect(read(CONV)?.customerName).toBe('Ana');
  });
});
