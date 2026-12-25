import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<Record<string, unknown>> = [];
vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (m: Record<string, unknown>) => {
        calls.push(m);
        return { data: { id: '1' }, error: null };
      },
    };
  },
}));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
process.env.RESEND_API_KEY = 're_test';
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 4).toString('base64');

const { sendEmail, cleanSubject } = await import('./email');
const { unsubscribeHeaders } = await import('./email/unsubscribe');

beforeEach(() => {
  calls.length = 0;
});

describe('sendEmail', () => {
  it('assunto sem quebra de linha (nada de cabeçalho injetado)', async () => {
    expect(cleanSubject('Voltou: Lençol\r\nBcc: x@y.com')).toBe('Voltou: Lençol Bcc: x@y.com');
    await sendEmail({ to: 'a@x.com', subject: 'Oi\nBcc: x@y.com', text: 'oi' });
    expect(calls[0].subject).toBe('Oi Bcc: x@y.com');
  });

  it('sempre manda texto puro e HTML, e a resposta ao noreply vai para o contato', async () => {
    await sendEmail({ to: 'a@x.com', subject: 'Oi', text: 'olá' });
    expect(calls[0].text).toBe('olá');
    expect(String(calls[0].html)).toContain('olá');
    expect(calls[0].replyTo).toMatch(/@/);
    expect(calls[0].headers).toBeUndefined();
  });

  it('e-mail não essencial leva List-Unsubscribe e o POST em um clique', async () => {
    await sendEmail({ to: 'a@x.com', subject: 'Oi', text: 'olá', headers: unsubscribeHeaders('a@x.com') });
    const h = calls[0].headers as Record<string, string>;
    expect(h['List-Unsubscribe']).toContain('/api/email/descadastrar?t=');
    expect(h['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });
});
