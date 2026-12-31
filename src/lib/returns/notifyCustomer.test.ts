import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const docs: Record<string, Record<string, unknown> | undefined> = {};
const docRef = (path: string) => ({
  get: async () => ({ id: path.split('/')[1], exists: !!docs[path], data: () => docs[path] }),
  update: vi.fn(async () => {}),
});
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (c: string) => ({ doc: (id: string) => docRef(`${c}/${id}`) }),
    runTransaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        get: (ref: { get: () => unknown }) => ref.get(),
        update: () => {},
      }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => 'del' } }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: vi.fn() }));

beforeAll(() => {
  process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
});

const { missedNotice, notifyCustomer, statusNotice, returnsWithoutConfirmation } = await import('./notifyCustomer');
const { sendEmail } = await import('@/lib/email/send');
const { readGuestAccessToken } = await import('@/lib/auth/guestAccess');

describe('statusNotice', () => {
  it('cada status pede o seu e-mail', () => {
    expect(statusNotice({ status: 'aprovada' })).toBe('aprovada');
    expect(statusNotice({ status: 'recusada' })).toBe('recusada');
    expect(statusNotice({ status: 'concluida' })).toBe('concluida');
    expect(statusNotice({ status: 'solicitada' })).toBe('recebida');
  });
  it('entregue no balcão: avisa que chegou', () => {
    expect(statusNotice({ status: 'aprovada', recebidaEm: '2026-11-12T15:00:00Z' })).toBe('chegou');
  });
  it('entregue pelos Correios: também', () => {
    expect(statusNotice({ status: 'aprovada', reversa: { entregueEm: '2026-11-12T15:00:00Z' } })).toBe('chegou');
  });
});

describe('returnsWithoutConfirmation', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const min = (n: number) => new Date(now - n * 60_000).toISOString();

  it('pega só quem passou de 10 min sem o e-mail, até 3 dias', () => {
    expect(
      returnsWithoutConfirmation(
        [
          { id: 'nova', createdAt: min(5) },
          { id: 'falhou', createdAt: min(30) },
          { id: 'avisada', createdAt: min(30), avisos: { recebida: min(29) } },
          { id: 'antiga', createdAt: min(5 * 24 * 60) },
          { id: 'sem-data' },
        ],
        now,
      ),
    ).toEqual(['falhou']);
  });
});

describe('missedNotice', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const ago = (min: number) => ({ toMillis: () => now - min * 60_000 });

  it('resposta da loja sem e-mail: tenta de novo entre 10 min e 3 dias', () => {
    expect(missedNotice({ status: 'recusada', updatedAt: ago(30) }, now)).toBe('recusada');
    expect(missedNotice({ status: 'recusada', updatedAt: ago(5) }, now)).toBeNull();
    expect(missedNotice({ status: 'recusada', updatedAt: ago(4 * 24 * 60) }, now)).toBeNull();
    expect(missedNotice({ status: 'recusada' }, now)).toBeNull();
    expect(missedNotice({ status: 'recusada', updatedAt: ago(30), avisos: { recusada: 'x' } }, now)).toBeNull();
  });

  it('chegou pelos Correios e o e-mail falhou: manda depois, mesmo com o código já enviado', () => {
    const d = {
      status: 'aprovada' as const,
      reversa: { entregueEm: '2026-12-05T11:00:00Z' },
      updatedAt: ago(30),
      avisos: { codigo: 'x' },
    };
    expect(missedNotice(d, now)).toBe('chegou');
    expect(missedNotice({ ...d, avisos: { chegou: 'x' } }, now)).toBeNull();
  });

  it('aprovada com o código já enviado: não volta atrás', () => {
    expect(missedNotice({ status: 'aprovada', updatedAt: ago(30), avisos: { codigo: 'x' } }, now)).toBeNull();
  });
});

describe('avisarCliente: link do e-mail', () => {
  const ORDER = 'ord_0123456789abcdef';
  const UID = 'aB3dE5gH7jK9mN1pQ3sT5vX7zA1c';
  beforeEach(() => {
    vi.mocked(sendEmail).mockClear();
    docs['returns/r1'] = { userId: UID, orderId: ORDER, type: 'troca', status: 'aprovada' };
    docs[`orders/${ORDER}`] = { userId: UID, customerEmail: 'cliente@example.com', customerName: 'Ana Souza' };
  });
  const sentEmail = () => vi.mocked(sendEmail).mock.calls[0][0] as { to: string; html: string; text: string };

  it('convidado: o botão abre a troca com o acesso dele, sem senha', async () => {
    docs[`users/${UID}`] = { email: 'cliente@example.com', name: 'Ana', guest: true };
    expect(await notifyCustomer('r1', 'aprovada')).toBe('enviado');
    const link = sentEmail().text.match(/https?:\/\/\S+/)![0];
    expect(link).toMatch(new RegExp(`/pedidos/${ORDER}/troca\\?acesso=`));
    expect(readGuestAccessToken(new URL(link).searchParams.get('acesso')!)).toEqual({ orderId: ORDER, uid: UID });
    expect(sentEmail().html).toContain('?acesso=');
  });

  it('troca com diferença: a aprovação leva o valor, o prazo e o link para pagar', async () => {
    docs[`users/${UID}`] = { email: 'cliente@example.com', name: 'Ana' };
    Object.assign(docs['returns/r1']!, { saldoCents: 2190, reenvioOrderId: 'nova' });
    docs['orders/nova'] = { status: 'pending_payment', createdAt: '2026-12-01T12:00:00Z' };
    expect(await notifyCustomer('r1', 'aprovada')).toBe('enviado');
    expect(sentEmail().text).toMatch(/pague R\$\s21,90 .* até 08\/12/);
    expect(sentEmail().text).toContain('/pedidos/nova');

    docs['orders/nova'] = { status: 'paid', createdAt: '2026-12-01T12:00:00Z' };
    vi.mocked(sendEmail).mockClear();
    await notifyCustomer('r1', 'concluida');
    expect(sentEmail().text).not.toContain('pague');
  });

  it('cliente com conta: link normal da troca, sem acesso', async () => {
    docs[`users/${UID}`] = { email: 'cliente@example.com', name: 'Ana' };
    expect(await notifyCustomer('r1', 'concluida')).toBe('enviado');
    expect(sentEmail().text).toMatch(new RegExp(`/pedidos/${ORDER}/troca$`));
    expect(sentEmail().html).not.toContain('acesso=');
  });
});
