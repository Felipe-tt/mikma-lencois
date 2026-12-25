import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Firestore em memória: só o que saidaPecas e desfazerSaida usam. */
const db = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>() }));

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    increment: (n: number) => ({ op: 'inc', n }),
    arrayUnion: (...v: unknown[]) => ({ op: 'union', v }),
    serverTimestamp: () => 'ts',
    delete: () => ({ op: 'del' }),
  },
}));

vi.mock('@/lib/firebase/admin', () => {
  const ref = (col: string, id: string) => ({ id, path: `${col}/${id}` });
  const snap = (r: { id: string; path: string }) => {
    const d = db.docs.get(r.path);
    return { id: r.id, exists: !!d, data: () => (d ? structuredClone(d) : undefined) };
  };
  interface Op {
    op: string;
    n?: number;
    v?: unknown[];
  }
  const aplicar = (path: string, data: Record<string, unknown>) => {
    const atual = { ...(db.docs.get(path) ?? {}) };
    for (const [k, val] of Object.entries(data)) {
      const o = val as Op;
      if (o && typeof o === 'object' && 'op' in o) {
        if (o.op === 'inc') atual[k] = (Number(atual[k]) || 0) + o.n!;
        else if (o.op === 'union') atual[k] = [...((atual[k] as unknown[]) ?? []), ...o.v!];
        else if (o.op === 'del') delete atual[k];
      } else atual[k] = val;
    }
    db.docs.set(path, atual);
  };
  return {
    adminDb: {
      collection: (col: string) => ({ doc: (id: string) => ref(col, id) }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const escritas: Array<[string, Record<string, unknown>]> = [];
        const tx = {
          get: async (r: { id: string; path: string }) => snap(r),
          getAll: async (...rs: Array<{ id: string; path: string }>) => rs.map(snap),
          update: (r: { path: string }, data: Record<string, unknown>) => {
            escritas.push([r.path, data]);
          },
        };
        const out = await fn(tx);
        for (const [p, d] of escritas) aplicar(p, d);
        return out;
      },
    },
  };
});

const { saidaPecas, desfazerSaida, PecaErro } = await import('./pecas.server');

function peca(codigo: string, sku = 'p1_v1') {
  db.docs.set(`pecas/${codigo}`, {
    codigo,
    sku,
    productId: 'p1',
    produto: 'Jogo de lençol',
    variacao: 'Casal',
    status: 'estoque',
    entrada: { em: '2026-01-01T00:00:00.000Z', por: 'Ana', lote: 'L', existente: false },
  });
}
const estoque = (sku = 'p1_v1') =>
  db.docs.get(`inventory/${sku}`) as { quantity: number; history?: Array<{ quantity: number }> };

beforeEach(() => {
  db.docs.clear();
  peca('AAAA0001');
  peca('AAAA0002');
});

describe('saidaPecas', () => {
  it('desce o número pelas peças bipadas', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 5, reserved: 0 });
    await saidaPecas(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana');
    expect(estoque().quantity).toBe(3);
    expect(estoque().history?.[0].quantity).toBe(2);
  });

  it('não vende peça reservada para pedido sem confirmar', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 2, reserved: 1 });
    const err = await saidaPecas(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana').catch(e => e);
    expect(err).toBeInstanceOf(PecaErro);
    expect(err.code).toBe('reservada');
    expect(estoque().quantity).toBe(2);
    expect(db.docs.get('pecas/AAAA0001')!.status).toBe('estoque');
  });

  it('com confirmação, a peça reservada sai', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 2, reserved: 1 });
    await saidaPecas(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana', true);
    expect(estoque().quantity).toBe(0);
  });

  it('defeito sai sem perguntar', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 1, reserved: 1 });
    await saidaPecas(['AAAA0001'], 'defeito', 'Ana');
    expect(estoque().quantity).toBe(0);
  });

  it('desfazer não deixa o número acima do que era quando ele não podia descer tudo', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 1, reserved: 0 });
    await saidaPecas(['AAAA0001', 'AAAA0002'], 'defeito', 'Ana');
    expect(estoque().quantity).toBe(0);
    expect(estoque().history?.[0].quantity).toBe(1);
    await desfazerSaida(['AAAA0001', 'AAAA0002'], 'Ana');
    expect(estoque().quantity).toBe(1);
    expect(db.docs.get('pecas/AAAA0002')!.status).toBe('estoque');
  });

  it('a mesma peça não sai duas vezes', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 5, reserved: 0 });
    await saidaPecas(['AAAA0001'], 'balcao', 'Ana');
    await expect(saidaPecas(['AAAA0001'], 'balcao', 'Ana')).rejects.toThrow('já saiu');
    expect(estoque().quantity).toBe(4);
  });
});
