import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
const data: Record<string, Record<string, Doc>> = {};
const authUsers: Record<string, { email?: string; displayName?: string; providerData: unknown[] }> = {};
const sent: Array<{ to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }> = [];
let failNext: string | null = null;

const DELETE = Symbol('delete');
let runs = 0;

function ref(col: string, id: string) {
  return {
    id,
    // Produto sem documento no teste conta como à venda.
    get: async () => ({
      exists: !!data[col]?.[id],
      data: () => data[col]?.[id] ?? (col === 'products' ? { active: true } : undefined),
    }),
    update: async (v: Doc) => {
      const next = { ...data[col][id], ...v };
      for (const [k, x] of Object.entries(v)) if (x === DELETE) delete next[k];
      data[col][id] = next;
    },
  };
}
function query(col: string, filters: Array<[string, string, unknown]> = [], page: { after?: string; n?: number } = {}) {
  const get = (d: Doc, path: string) => path.split('.').reduce<unknown>((o, k) => (o as Doc | undefined)?.[k], d);
  return {
    where: (f: string, op: string, v: unknown) => query(col, [...filters, [f, op, v]], page),
    orderBy: () => query(col, filters, page),
    startAfter: (d: { id: string }) => query(col, filters, { ...page, after: d.id }),
    limit: (n: number) => query(col, filters, { ...page, n }),
    get: async () => {
      const all = Object.entries(data[col] ?? {})
        .filter(([, d]) =>
          filters.every(([f, op, v]) => {
            const x = get(d, f);
            if (op === '==') return x === v;
            if (op === 'in') return (v as unknown[]).includes(x);
            const t = (x as Date)?.getTime?.() ?? NaN;
            return op === '>=' ? t >= (v as Date).getTime() : t <= (v as Date).getTime();
          }),
        )
        .map(([id, d]) => ({ id, ref: ref(col, id), data: () => d }));
      const start = page.after ? all.findIndex(d => d.id === page.after) + 1 : 0;
      const docs = all.slice(start, page.n ? start + page.n : undefined);
      return { docs, size: docs.length };
    },
  };
}

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({ ...query(col), doc: (id: string) => ref(col, id) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      runs++;
      return fn({
        get: (r: { get: () => Promise<unknown> }) => r.get(),
        update: (r: { update: (v: Doc) => Promise<void> }, v: Doc) => {
          void r.update(v);
        },
      });
    },
  },
  adminAuth: {
    getUser: async (uid: string) => {
      const u = authUsers[uid];
      if (!u) throw new Error('not found');
      return u;
    },
  },
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE } }));
vi.mock('@/lib/email/send', () => ({
  emailEnabled: () => true,
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    if (failNext) {
      const code = failNext;
      failNext = null;
      throw Object.assign(new Error(code), { code });
    }
    sent.push(m);
  },
}));

// Link de acesso do convidado (lib/auth/guestAccess.ts) é assinado com a chave de PII.
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString('base64');

const { sendReviewReminders, reviewReminderEmail } = await import('./reviewReminders');
const { optOutId } = await import('@/lib/email/unsubscribe');

const NOW = new Date('2026-11-04T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000);
const order = (userId: string, deliveredDaysAgo: number, items: Array<[string, string]>, extra: Doc = {}) => ({
  userId,
  status: 'delivered',
  delivery: { deliveredAt: daysAgo(deliveredDaysAgo) },
  items: items.map(([productId, productName]) => ({ productId, productName })),
  ...extra,
});

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k];
  for (const k of Object.keys(authUsers)) delete authUsers[k];
  sent.length = 0;
  failNext = null;
  runs = 0;
  authUsers.ana = { email: 'ana@x.com', providerData: [{ providerId: 'password' }] };
  authUsers.convidado = { providerData: [] };
  data.users = { ana: { email: 'ana@x.com', name: 'Ana Souza' }, convidado: { email: 'c@x.com' } };
});

describe('lembrete de avaliação', () => {
  it('produto escondido do site fica de fora; sem nenhum, não manda', async () => {
    data.products = { fronha: { active: false } };
    data.orders = {
      p1: order('ana', 6, [
        ['lencol', 'Lençol Floral'],
        ['fronha', 'Fronha Lisa'],
      ]),
      p2: order('ana', 6, [['fronha', 'Fronha Lisa']]),
    };
    expect((await sendReviewReminders(NOW)).sent).toBe(1);
    expect(sent[0].text).not.toContain('fronha#');
    expect(data.orders.p2.reviewReminderResult).toBe('fora do site');
  });

  it('manda um lembrete só dos produtos sem avaliação, uma vez por pedido', async () => {
    data.orders = {
      p1: order('ana', 6, [
        ['lencol', 'Lençol Floral'],
        ['fronha', 'Fronha Lisa'],
      ]),
    };
    data.reviews = { r1: { orderId: 'p1', productId: 'fronha' } };

    const r = await sendReviewReminders(NOW);
    expect(r.sent).toBe(1);
    expect(sent[0].to).toBe('ana@x.com');
    expect(sent[0].subject).toBe('Conte o que achou de Lençol Floral');
    expect(sent[0].text).toContain('/produtos/lencol#avaliar');
    expect(sent[0].text).not.toContain('fronha#');
    expect(data.orders.p1.reviewReminderAt).toBe(NOW.toISOString());

    const again = await sendReviewReminders(NOW);
    expect(again.sent).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('leva o descadastro e não manda para quem saiu da lista', async () => {
    data.orders = { p1: order('ana', 6, [['a', 'A']]) };
    await sendReviewReminders(NOW);
    expect(sent[0].headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(sent[0].text).toContain('/api/email/descadastrar?t=');
    expect(sent[0].html).toContain('Não quero mais receber estes e-mails');

    sent.length = 0;
    data.orders = { p2: order('ana', 6, [['a', 'A']]) };
    data.emailOptOuts = { [optOutId('Ana@X.com')]: { createdAt: NOW.toISOString() } };
    const r = await sendReviewReminders(NOW);
    expect(sent).toHaveLength(0);
    expect(r.skipped).toBe(1);
    expect(data.orders.p2.reviewReminderResult).toBe('descadastrado');
  });

  it('não manda cedo demais, para entrega antiga, para convidado nem para quem já avaliou tudo', async () => {
    data.orders = {
      cedo: order('ana', 2, [['a', 'A']]),
      velho: order('ana', 40, [['a', 'A']]),
      convidado: order('convidado', 6, [['a', 'A']]),
      avaliado: order('ana', 7, [['a', 'A']]),
      cancelado: order('ana', 6, [['a', 'A']], { status: 'cancelled' }),
    };
    data.reviews = { r: { orderId: 'avaliado', productId: 'a' } };

    const r = await sendReviewReminders(NOW);
    expect(sent).toHaveLength(0);
    expect(r.skipped).toBe(2);
    expect(data.orders.convidado.reviewReminderResult).toBe('sem login');
    expect(data.orders.avaliado.reviewReminderResult).toBe('ja avaliado');
    expect(data.orders.cedo.reviewReminderAt).toBeUndefined();
  });

  it('falha passageira do e-mail não marca o pedido (tenta de novo amanhã)', async () => {
    data.orders = { p1: order('ana', 6, [['a', 'A']]) };
    failNext = 'rate_limit_exceeded';
    await sendReviewReminders(NOW);
    expect(data.orders.p1.reviewReminderAt).toBeUndefined();

    failNext = 'invalid_to_address';
    await sendReviewReminders(NOW);
    expect(data.orders.p1.reviewReminderResult).toBe('email recusado');
  });

  it('duas rodadas ao mesmo tempo mandam um lembrete só (marca antes de enviar)', async () => {
    data.orders = { p1: order('ana', 6, [['a', 'A']]) };
    const [a, b] = await Promise.all([sendReviewReminders(NOW), sendReviewReminders(NOW)]);
    expect(runs).toBe(2);
    expect(a.sent + b.sent).toBe(1);
    expect(sent).toHaveLength(1);
    expect(data.orders.p1.reviewReminderResult).toBe('enviado');
  });

  it('com o link do Google: convidado recebe o convite e o cliente com conta também vê o link', async () => {
    data.settings = { store: { googleReviewUrl: 'https://g.page/r/mikma/review' } };
    data.orders = { conv: order('convidado', 6, [['a', 'A']]), ana: order('ana', 6, [['a', 'A']]) };
    const r = await sendReviewReminders(NOW);
    expect(r.sent).toBe(2);
    const toGuest = sent.find(m => m.to === 'c@x.com')!;
    expect(toGuest.text).toContain('https://g.page/r/mikma/review');
    expect(toGuest.text).not.toContain('#avaliar');
    const toAna = sent.find(m => m.to === 'ana@x.com')!;
    expect(toAna.text).toContain('/produtos/a#avaliar');
    expect(toAna.text).toContain('Avalie no Google: https://g.page/r/mikma/review');
  });

  it('convidado recebe o lembrete dos produtos com o link que abre o pedido', async () => {
    authUsers.hospede = { providerData: [] };
    data.users.hospede = { email: 'h@x.com', name: 'Helena Prado', guest: true };
    data.orders = {
      h1: order('hospede', 6, [
        ['a', 'A'],
        ['b', 'B'],
      ]),
    };
    const r = await sendReviewReminders(NOW);
    expect(r.sent).toBe(1);
    expect(sent[0].to).toBe('h@x.com');
    expect(sent[0].text).toMatch(/\/pedidos\/h1\?acesso=/);
    expect(sent[0].text).not.toContain('#avaliar');
    expect(data.orders.h1.reviewReminderAt).toBeDefined();
  });

  it('link salvo que não é do Google é ignorado', async () => {
    data.settings = { store: { googleReviewUrl: 'https://golpe.example.com' } };
    data.orders = { conv: order('convidado', 6, [['a', 'A']]) };
    await sendReviewReminders(NOW);
    expect(sent).toHaveLength(0);
    expect(data.orders.conv.reviewReminderResult).toBe('sem login');
  });

  it('acha o pedido novo depois de mais de uma página de pedidos já lembrados', async () => {
    data.orders = {};
    for (let i = 0; i < 250; i++) {
      data.orders[`velho${i}`] = order('ana', 10, [['lencol', 'Lençol']], { reviewReminderAt: 'x' });
    }
    data.orders.novo = order('ana', 6, [['lencol', 'Lençol Floral']]);
    const r = await sendReviewReminders(NOW);
    expect(r.sent).toBe(1);
    expect(data.orders.novo.reviewReminderAt).toBe(NOW.toISOString());
  });

  it('com vários produtos, lista cada um e escapa o nome', () => {
    const m = reviewReminderEmail('Bia', 'abcdef123456', [
      { productId: 'a', productName: 'Lençol <Rosa>' },
      { productId: 'b', productName: 'Fronha' },
    ]);
    expect(m.subject).toBe('O que achou da sua compra?');
    expect(m.html).toContain('Lençol &lt;Rosa&gt;');
    expect(m.html).not.toContain('<Rosa>');
    expect(m.html).toContain('/conta/pedidos');
  });

  it('com um produto feminino, o assunto não erra o gênero', () => {
    const m = reviewReminderEmail('Bia', 'abcdef123456', [{ productId: 'f', productName: 'Fronha Avulsa' }]);
    expect(m.subject).toBe('Conte o que achou de Fronha Avulsa');
    expect(m.html).toContain('o que achou de <strong>Fronha Avulsa</strong>');
    expect(m.html).not.toMatch(/achou do /);
  });
});

describe('lembrete de avaliação e devolução', () => {
  const withSku = (userId: string, items: Array<[string, string, number]>) => ({
    userId,
    status: 'delivered',
    delivery: { deliveredAt: daysAgo(6) },
    items: items.map(([productId, sku, quantity]) => ({ productId, productName: productId, sku, quantity })),
  });

  it('pedido devolvido por inteiro não recebe lembrete', async () => {
    data.orders = { p1: withSku('ana', [['lencol', 'l1', 1]]) };
    data.returns = {
      d1: { orderId: 'p1', type: 'devolucao', status: 'concluida', items: [{ sku: 'l1', quantity: 1 }] },
    };
    const r = await sendReviewReminders(NOW);
    expect(sent).toHaveLength(0);
    expect(r.skipped).toBe(1);
    expect(data.orders.p1.reviewReminderResult).toBe('devolvido');
  });

  it('devolução de parte, recusada ou troca: lembra do que ficou com o cliente', async () => {
    data.orders = {
      parte: withSku('ana', [
        ['lencol', 'l1', 1],
        ['fronha', 'f1', 2],
      ]),
      recusada: withSku('ana', [['lencol', 'l1', 1]]),
      troca: withSku('ana', [['lencol', 'l1', 1]]),
    };
    data.returns = {
      a: {
        orderId: 'parte',
        type: 'devolucao',
        status: 'aprovada',
        items: [
          { sku: 'l1', quantity: 1 },
          { sku: 'f1', quantity: 1 },
        ],
      },
      b: { orderId: 'recusada', type: 'devolucao', status: 'recusada', items: [{ sku: 'l1', quantity: 1 }] },
      c: { orderId: 'troca', type: 'troca', status: 'concluida', items: [{ sku: 'l1', quantity: 1 }] },
    };
    await sendReviewReminders(NOW);
    expect(sent).toHaveLength(3);
    const pillowcaseMessage = sent.find(m => m.text.includes('fronha'))!;
    expect(pillowcaseMessage.text).not.toContain('/produtos/lencol');
  });

  it('troca do tamanho: um lembrete só, pela peça nova, e nenhum se já avaliou', async () => {
    const line = { items: [{ productId: 'lencol', productName: 'Lençol', sku: 'l1', quantity: 1 }] };
    data.orders = {
      origem: order('ana', 12, [], line),
      nova: order('ana', 6, [], { ...line, troca: { origemOrderId: 'origem' } }),
    };
    data.returns = {
      t: { orderId: 'origem', type: 'troca', status: 'concluida', reenvioOrderId: 'nova', items: line.items },
    };
    await sendReviewReminders(NOW);
    expect(sent).toHaveLength(1);
    expect(data.orders.nova.reviewReminderResult).toBe('enviado');

    sent.length = 0;
    delete data.orders.nova.reviewReminderAt;
    data.reviews = { r1: { orderId: 'origem', productId: 'lencol' } };
    await sendReviewReminders(NOW);
    expect(sent).toHaveLength(0);
  });
});
