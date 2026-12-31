import { beforeEach, describe, expect, it, vi } from 'vitest';

// Banco em memória mínimo: o que o cron do "avise-me" usa.
type Data = Record<string, unknown>;
const DEL = { del: true };
const db = new Map<string, Data>();
const reads: string[] = [];
const failDelete = new Set<string>();

function ref(path: string) {
  return {
    path,
    id: path.split('/').pop()!,
    get: async () => snap(path),
    update: async (patch: Data) => {
      const cur = db.get(path);
      if (!cur) throw new Error('NOT_FOUND');
      const next = { ...cur };
      for (const [k, v] of Object.entries(patch)) {
        if (v === DEL) delete next[k];
        else next[k] = v;
      }
      db.set(path, next);
    },
    delete: async () => {
      if (failDelete.has(path)) throw new Error('UNAVAILABLE');
      db.delete(path);
    },
  };
}
function snap(path: string) {
  const data = db.get(path);
  return { id: path.split('/').pop()!, ref: ref(path), exists: !!data, data: () => (data ? { ...data } : undefined) };
}
function query(col: string, filters: Array<[string, string, unknown]> = [], max = Infinity): unknown {
  return {
    where: (f: string, op: string, v: unknown) => query(col, [...filters, [f, op, v]], max),
    select: () => query(col, filters, max),
    limit: (n: number) => query(col, filters, n),
    doc: (id: string) => ref(`${col}/${id}`),
    get: async () => {
      const docs = [...db.keys()]
        .filter(p => p.startsWith(`${col}/`))
        .filter(p =>
          filters.every(([f, op, v]) => {
            const a = db.get(p)![f] as never;
            if (op === '<') return a < (v as never);
            if (op === '>') return a > (v as never);
            if (op === 'in') return (v as unknown[]).includes(a);
            throw new Error(op);
          }),
        )
        .slice(0, max)
        .map(snap);
      if (col === 'restockRequests') reads.push(...docs.map(d => d.id));
      return { size: docs.length, docs };
    },
  };
}
const adminDb = {
  collection: (c: string) => query(c),
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
    const writes: Array<() => Promise<void>> = [];
    const tx = {
      get: (r: ReturnType<typeof ref>) => r.get(),
      update: (r: ReturnType<typeof ref>, d: Data) => {
        writes.push(() => r.update(d));
      },
    };
    const out = await fn(tx);
    for (const w of writes) await w();
    return out;
  },
};
vi.mock('@/lib/firebase/admin', () => ({ adminDb }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DEL } }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email/send', () => ({ emailEnabled: () => true, sendEmail: (...a: unknown[]) => sendEmail(...a) }));

// Link de descadastro é assinado com a chave de PII.
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');

const { notifyRestockRequests } = await import('./restockRequests');
const { optOutId } = await import('@/lib/email/unsubscribe');

const recent = () => new Date(Date.now() - 86_400_000).toISOString();
function order(id: string, productId: string, variantId: string, extra: Data = {}) {
  db.set(`restockRequests/${id}`, { productId, variantId, email: `${id}@exemplo.com`, createdAt: recent(), ...extra });
}

beforeEach(() => {
  db.clear();
  reads.length = 0;
  failDelete.clear();
  sendEmail.mockReset();
  sendEmail.mockImplementation(async () => ({}));
  db.set('products/p1', { name: 'Fronha', active: true, variants: [{ id: 'v1', size: 'casal' }, { id: 'v2' }] });
  db.set('products/p2', { name: 'Lençol', active: true, variants: [{ id: 'v1' }] });
  db.set('inventory/p1_v1', { productId: 'p1', quantity: 3, reserved: 0 });
  db.set('inventory/p1_v2', { productId: 'p1', quantity: 1, reserved: 1 });
  db.set('inventory/p2_v1', { productId: 'p2', quantity: 0, reserved: 0 });
});

describe('avise-me: cron', () => {
  it('vendas pausadas: guarda o pedido e avisa quando a loja reabre', async () => {
    order('a', 'p1', 'v1');
    db.set('settings/store', { salesPaused: true });
    expect((await notifyRestockRequests()).notified).toBe(0);
    expect(db.has('restockRequests/a')).toBe(true);
    db.set('settings/store', { salesPaused: false });
    expect((await notifyRestockRequests()).notified).toBe(1);
  });

  it('lê só os pedidos de produtos com estoque e avisa a variação que voltou', async () => {
    order('a', 'p1', 'v1');
    order('b', 'p1', 'v2');
    order('c', 'p2', 'v1');
    const r = await notifyRestockRequests();
    expect(r.notified).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.has('restockRequests/a')).toBe(false);
    expect(db.has('restockRequests/b')).toBe(true);
    expect(db.has('restockRequests/c')).toBe(true);
    expect(reads).not.toContain('c');
  });

  it('e-mail enviado e falha ao apagar: não manda de novo na hora seguinte', async () => {
    order('a', 'p1', 'v1');
    failDelete.add('restockRequests/a');
    await notifyRestockRequests();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.get('restockRequests/a')?.claimedAt).toBeTruthy();
    failDelete.clear();
    await notifyRestockRequests();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.has('restockRequests/a')).toBe(false);
  });

  it('falha passageira do provedor solta o pedido para a próxima hora', async () => {
    order('a', 'p1', 'v1');
    sendEmail.mockRejectedValueOnce(Object.assign(new Error('limite'), { code: 'rate_limit_exceeded' }));
    await notifyRestockRequests();
    expect(db.get('restockRequests/a')?.claimedAt).toBeUndefined();
    await notifyRestockRequests();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(db.has('restockRequests/a')).toBe(false);
  });

  it('e-mail recusado conta tentativa e solta o pedido', async () => {
    order('a', 'p1', 'v1');
    sendEmail.mockRejectedValueOnce(Object.assign(new Error('inválido'), { code: 'validation_error' }));
    await notifyRestockRequests();
    expect(db.get('restockRequests/a')).toMatchObject({ attempts: 1 });
    expect(db.get('restockRequests/a')?.claimedAt).toBeUndefined();
  });

  it('apaga os vencidos, mesmo de produto sem estoque', async () => {
    order('velho', 'p2', 'v1', { createdAt: new Date(Date.now() - 200 * 86_400_000).toISOString() });
    order('novo', 'p2', 'v1');
    const r = await notifyRestockRequests();
    expect(r.expired).toBe(1);
    expect(db.has('restockRequests/velho')).toBe(false);
    expect(db.has('restockRequests/novo')).toBe(true);
  });

  it('produto inativo não avisa', async () => {
    db.set('products/p1', { name: 'Fronha', active: false, variants: [{ id: 'v1' }] });
    order('a', 'p1', 'v1');
    await notifyRestockRequests();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(db.has('restockRequests/a')).toBe(true);
  });

  it('leva o descadastro em um clique e não avisa quem saiu da lista', async () => {
    order('a', 'p1', 'v1');
    order('b', 'p1', 'v1');
    db.set(`emailOptOuts/${optOutId('B@exemplo.com ')}`, { createdAt: new Date().toISOString() });
    const r = await notifyRestockRequests();
    expect(r.notified).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0] as {
      to: string;
      headers?: Record<string, string>;
      text: string;
      html: string;
      replyTo?: string;
    };
    expect(mail.to).toBe('a@exemplo.com');
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.replyTo).toBeTruthy();
    expect(mail.text).toContain('/api/email/descadastrar?t=');
    expect(mail.html).toContain('/api/email/descadastrar?t=');
    // Pedido de quem saiu é descartado, sem e-mail.
    expect(db.has('restockRequests/b')).toBe(false);
  });

  it('pedir o aviso de novo depois de sair da lista vale como novo consentimento', async () => {
    const leftAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    db.set(`emailOptOuts/${optOutId('a@exemplo.com')}`, { createdAt: leftAt });
    order('a', 'p1', 'v1'); // pedido ontem, depois do descadastro
    const r = await notifyRestockRequests();
    expect(r.notified).toBe(1);
    expect((sendEmail.mock.calls[0][0] as { to: string }).to).toBe('a@exemplo.com');
  });
});
