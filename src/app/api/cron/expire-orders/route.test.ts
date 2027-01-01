import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
const orders: Record<string, Doc> = {};
const sent: string[] = [];
/** Serviço de e-mail fora do ar. */
let mailDown = false;
/** Simula o webhook de pagamento chegando entre a leitura do cron e a marcação. */
let payDuringRun: string | null = null;

function ref(id: string) {
  return {
    id,
    get: async () => ({ exists: !!orders[id], data: () => orders[id] }),
    update: async (v: Doc) => {
      orders[id] = { ...orders[id], ...v };
    },
  };
}

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({
      where: () => ({
        get: async () => {
          const docs = Object.entries(orders)
            .filter(([, d]) => d.status === 'pending_payment' || d.status === 'payment_expired')
            .map(([id, d]) => ({ id, ref: ref(id), data: () => ({ ...d }) }));
          if (payDuringRun) orders[payDuringRun] = { ...orders[payDuringRun], status: 'paid' };
          return { docs };
        },
      }),
      doc: (id: string) =>
        col === 'orders' ? ref(id) : { get: async () => ({ data: () => ({ email: `${id}@x.com`, name: 'Ana' }) }) },
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const writes: Array<[string, Doc]> = [];
      const out = await fn({
        get: async (r: { id: string }) => ({ exists: !!orders[r.id], data: () => orders[r.id] }),
        update: (r: { id: string }, v: Doc) => {
          writes.push([r.id, v]);
        },
      });
      for (const [id, v] of writes) orders[id] = { ...orders[id], ...v };
      return out;
    },
  },
  adminAuth: { getUser: async () => ({}) },
}));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'ts', arrayUnion: (...a: unknown[]) => a, delete: () => null },
}));
vi.mock('@/lib/platform/cronAuth', () => ({ cronUnauthorized: () => null }));
vi.mock('@/lib/orders/syncPayment', () => ({ syncOrderPayment: async () => 'pending' }));
vi.mock('@/lib/orders/replacedOrder', () => ({ paidReplacement: async () => null }));
vi.mock('@/lib/orders/releaseReservation', () => ({
  NO_RELEASE: () => {},
  prepareReservationRelease: async () => () => {},
}));
vi.mock('@/lib/orders/couponUsage', () => ({ releaseCouponUse: async () => {} }));
vi.mock('@/lib/payments/abacatepayApi', () => ({ archiveOrderProduct: async () => {} }));
vi.mock('@/lib/auth/guestAccess', () => ({ GUEST_EMAIL_LINK_TTL_MS: 1, guestOrderLink: () => undefined }));
vi.mock('@/lib/email/send', () => ({
  emailEnabled: () => true,
  sendEmail: async (m: { to: string; subject: string }) => {
    if (mailDown) throw new Error('fora do ar');
    sent.push(m.subject);
  },
}));
vi.mock('@/lib/email/orderStatusEmails', () => ({
  buildCancelled: () => ({ subject: 'cancelado', text: '', html: '' }),
  buildPaymentReminder: () => ({ subject: 'lembrete', text: '', html: '' }),
}));

const { GET } = await import('./route');
const req = () => new NextRequest('https://mikma.com.br/api/cron/expire-orders');
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

beforeEach(() => {
  for (const k of Object.keys(orders)) delete orders[k];
  sent.length = 0;
  payDuringRun = null;
  mailDown = false;
});

describe('cron expire-orders: lembrete de pagamento', () => {
  it('manda o lembrete uma vez só, mesmo com a rotina rodando de novo', async () => {
    orders.o1 = { status: 'pending_payment', userId: 'u1', createdAt: hoursAgo(30), items: [], totalCents: 1000 };
    await GET(req());
    await GET(req());
    expect(sent).toEqual(['lembrete']);
  });

  it('peça nova de troca espera 7 dias: não cancela em 48h, lembra na véspera e só então cancela', async () => {
    const exchange = {
      status: 'pending_payment',
      userId: 'u1',
      items: [],
      totalCents: 1000,
      troca: { returnId: 'r1' },
    };
    orders.o1 = { ...exchange, createdAt: hoursAgo(5 * 24) };
    await GET(req());
    expect(orders.o1.status).toBe('pending_payment');
    expect(sent).toEqual([]);
    orders.o1.createdAt = hoursAgo(6 * 24 + 1);
    await GET(req());
    expect(sent).toEqual(['lembrete']);
    orders.o1.createdAt = hoursAgo(7 * 24 + 1);
    await GET(req());
    expect(orders.o1.status).toBe('cancelled');
  });

  it('e-mail fora do ar: o lembrete tenta de novo e o cancelamento fica anotado para reenviar', async () => {
    orders.o1 = { status: 'pending_payment', userId: 'u1', createdAt: hoursAgo(30), items: [], totalCents: 1000 };
    mailDown = true;
    await GET(req());
    expect(orders.o1.cancellationWarningSentAt).toBeFalsy();
    mailDown = false;
    await GET(req());
    expect(sent).toEqual(['lembrete']);
    mailDown = true;
    orders.o1.createdAt = hoursAgo(49);
    await GET(req());
    expect(orders.o1).toMatchObject({ status: 'cancelled', closingEmailPending: { kind: 'cancelled' } });
  });

  it('compra comum continua cancelada em 48h', async () => {
    orders.o1 = { status: 'pending_payment', userId: 'u1', createdAt: hoursAgo(49), items: [], totalCents: 1000 };
    await GET(req());
    expect(orders.o1.status).toBe('cancelled');
  });

  it('pedido pago no meio da rodada não recebe o "vai cancelar"', async () => {
    orders.o1 = { status: 'pending_payment', userId: 'u1', createdAt: hoursAgo(30), items: [], totalCents: 1000 };
    payDuringRun = 'o1';
    const res = await (await GET(req())).json();
    expect(sent).toEqual([]);
    expect(res.warned).toBe(0);
    expect(orders.o1.cancellationWarningSentAt).toBeUndefined();
  });
});

describe('pagamento que chegou depois do vencimento', () => {
  const late = (refundStatus: string, h: number) => ({
    status: 'payment_expired',
    userId: 'u1',
    items: [],
    createdAt: hoursAgo(h),
    payment: { method: 'pix', lateCaptureTxId: 'pix_a', refundStatus },
  });

  it('esperando a loja: sem lembrete e sem cancelar', async () => {
    orders.a = late('pending', 30);
    orders.b = late('pending', 60);
    await GET(req());
    expect(sent).toEqual([]);
    expect(orders.b.status).toBe('payment_expired');
  });

  it('já devolvido: cancela sem dizer que não pagou', async () => {
    orders.a = late('done', 60);
    await GET(req());
    expect(orders.a.status).toBe('cancelled');
    expect(sent).toEqual([]);
  });
});
