import type { Resend } from 'resend';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ATTACHMENTS_PER_DAY, MAX_ATTACHMENTS_PER_EMAIL, saveInboundAttachments } from './inboundAttachments';

const save = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('@/lib/firebase/admin', () => ({
  adminStorage: { bucket: () => ({ file: (path: string) => ({ save: (...a: unknown[]) => save(path, ...a) }) }) },
}));

let quota = 0;
const rateLimit = vi.fn(async (..._a: unknown[]) => quota-- > 0);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: (...a: unknown[]) => rateLimit(...a) }));

function resendWith(list: ReturnType<typeof vi.fn>) {
  const sentList = vi.fn();
  return {
    client: { emails: { attachments: { list: sentList }, receiving: { attachments: { list } } } } as unknown as Resend,
    sentList,
  };
}

describe('saveInboundAttachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<xml/>', { status: 200 })),
    );
  });

  it('lista pelo endpoint de recebidos e guarda o XML da nota no Storage', async () => {
    const list = vi.fn(async () => ({
      data: {
        data: [
          { filename: 'NFe123-procNFe.xml', content_type: 'application/xml', download_url: 'https://resend.test/a1' },
        ],
      },
    }));
    const { client, sentList } = resendWith(list);
    const r = await saveInboundAttachments(client, 'em_1', '<p>oi</p>');
    expect(list).toHaveBeenCalledWith({ emailId: 'em_1' });
    expect(sentList).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.attachments).toEqual([
      expect.objectContaining({
        filename: 'NFe123-procNFe.xml',
        contentType: 'application/xml',
        isImage: false,
        path: expect.stringMatching(/^email-attachments\/em_1\/\d+_NFe123-procNFe\.xml$/),
      }),
    ]);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('imagem colada no corpo não vira anexo; anexo sem nome vira "anexo"', async () => {
    const list = vi.fn(async () => ({
      data: {
        data: [
          { filename: 'foto.png', content_type: 'image/png', content_id: 'c1', download_url: 'https://resend.test/a1' },
          { content_type: 'application/pdf', download_url: 'https://resend.test/a2' },
        ],
      },
    }));
    const r = await saveInboundAttachments(resendWith(list).client, 'em_2', '<img src="data:image/png;base64,AAA">');
    expect(r.attachments.map(a => a.filename)).toEqual(['anexo']);
  });

  it('lista que falha devolve ok false (o painel pode tentar de novo)', async () => {
    const list = vi.fn(async () => ({ data: null, error: { message: 'not found' } }));
    const r = await saveInboundAttachments(resendWith(list).client, 'em_3', '');
    expect(r).toEqual({ ok: false, attachments: [] });
  });

  const many = (n: number) =>
    vi.fn(async () => ({
      data: {
        data: Array.from({ length: n }, (_, i) => ({
          filename: `f${i}.pdf`,
          content_type: 'application/pdf',
          download_url: `https://resend.test/${i}`,
        })),
      },
    }));

  it('guarda no máximo MAX_ATTACHMENTS_PER_EMAIL anexos por e-mail', async () => {
    const r = await saveInboundAttachments(resendWith(many(MAX_ATTACHMENTS_PER_EMAIL + 5)).client, 'em_9', '');
    expect(r.attachments).toHaveLength(MAX_ATTACHMENTS_PER_EMAIL);
    expect(save).toHaveBeenCalledTimes(MAX_ATTACHMENTS_PER_EMAIL);
    // Sem cotaDiaria (botão "Buscar anexos" da equipe): não conta no teto do dia.
    expect(rateLimit).not.toHaveBeenCalled();
  });

  it('com cotaDiaria (webhook), passou do teto do dia: não baixa nem guarda o resto', async () => {
    quota = 2;
    const r = await saveInboundAttachments(resendWith(many(4)).client, 'em_10', '', { cotaDiaria: true });
    expect(r.ok).toBe(true);
    expect(r.attachments).toHaveLength(2);
    expect(save).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(rateLimit).toHaveBeenCalledWith('email-anexos-dia', ATTACHMENTS_PER_DAY, 86_400_000);
  });
});
