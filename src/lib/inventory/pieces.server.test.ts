import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Firestore em memória: só o que dispatchPieces e undoDispatch usam. */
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
  const apply = (path: string, data: Record<string, unknown>) => {
    const current = { ...(db.docs.get(path) ?? {}) };
    for (const [k, val] of Object.entries(data)) {
      const o = val as Op;
      if (o && typeof o === 'object' && 'op' in o) {
        if (o.op === 'inc') current[k] = (Number(current[k]) || 0) + o.n!;
        else if (o.op === 'union') current[k] = [...((current[k] as unknown[]) ?? []), ...o.v!];
        else if (o.op === 'del') delete current[k];
      } else current[k] = val;
    }
    db.docs.set(path, current);
  };
  return {
    adminDb: {
      collection: (col: string) => ({ doc: (id: string) => ref(col, id) }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const writes: Array<[string, Record<string, unknown>]> = [];
        const tx = {
          get: async (r: { id: string; path: string }) => snap(r),
          getAll: async (...rs: Array<{ id: string; path: string }>) => rs.map(snap),
          update: (r: { path: string }, data: Record<string, unknown>) => {
            writes.push([r.path, data]);
          },
        };
        const out = await fn(tx);
        for (const [p, d] of writes) apply(p, d);
        return out;
      },
    },
  };
});

const { dispatchPieces, undoDispatch, PieceError } = await import('./pieces.server');

function piece(code: string, sku = 'p1_v1') {
  db.docs.set(`pecas/${code}`, {
    codigo: code,
    sku,
    productId: 'p1',
    produto: 'Jogo de lençol',
    variacao: 'Casal',
    status: 'estoque',
    entrada: { em: '2026-01-01T00:00:00.000Z', por: 'Ana', lote: 'L', existente: false },
  });
}
const stock = (sku = 'p1_v1') =>
  db.docs.get(`inventory/${sku}`) as { quantity: number; history?: Array<{ quantity: number; reason?: string }> };

beforeEach(() => {
  db.docs.clear();
  piece('AAAA0001');
  piece('AAAA0002');
});

describe('dispatchPieces', () => {
  it('desce o número pelas peças bipadas', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 5, reserved: 0 });
    await dispatchPieces(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana');
    expect(stock().quantity).toBe(3);
    expect(stock().history?.[0].quantity).toBe(2);
  });

  it('não vende peça reservada para pedido sem confirmar', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 2, reserved: 1 });
    const err = await dispatchPieces(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana').catch(e => e);
    expect(err).toBeInstanceOf(PieceError);
    expect(err.code).toBe('reservada');
    expect(stock().quantity).toBe(2);
    expect(db.docs.get('pecas/AAAA0001')!.status).toBe('estoque');
  });

  it('com confirmação, a peça reservada sai', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 2, reserved: 1 });
    await dispatchPieces(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana', true);
    expect(stock().quantity).toBe(0);
  });

  it('mesmo lote de novo (a resposta se perdeu): responde como feito, sem descontar outra vez', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 5, reserved: 0 });
    await dispatchPieces(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana', false, 'lote-1');
    await dispatchPieces(['AAAA0001', 'AAAA0002'], 'balcao', 'Ana', false, 'lote-1');
    expect(stock().quantity).toBe(3);
    await expect(dispatchPieces(['AAAA0001'], 'balcao', 'Ana', false, 'lote-2')).rejects.toThrow(/já saiu/);
  });

  it('defeito sai sem perguntar', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 1, reserved: 1 });
    await dispatchPieces(['AAAA0001'], 'defeito', 'Ana');
    expect(stock().quantity).toBe(0);
  });

  it('desfazer não deixa o número acima do que era quando ele não podia descer tudo', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 1, reserved: 0 });
    await dispatchPieces(['AAAA0001', 'AAAA0002'], 'defeito', 'Ana');
    expect(stock().quantity).toBe(0);
    expect(stock().history?.[0].quantity).toBe(1);
    await undoDispatch(['AAAA0001', 'AAAA0002'], 'Ana');
    expect(stock().quantity).toBe(1);
    expect(db.docs.get('pecas/AAAA0002')!.status).toBe('estoque');
    // Guarda o motivo (as vendas do dia não mudam), e repetir não soma de novo.
    expect(stock().history?.[1].reason).toBe('Desfeito: Peça com defeito');
    await undoDispatch(['AAAA0001', 'AAAA0002'], 'Ana');
    expect(stock().quantity).toBe(1);
  });

  it('a mesma peça não sai duas vezes', async () => {
    db.docs.set('inventory/p1_v1', { quantity: 5, reserved: 0 });
    await dispatchPieces(['AAAA0001'], 'balcao', 'Ana');
    await expect(dispatchPieces(['AAAA0001'], 'balcao', 'Ana')).rejects.toThrow('já saiu');
    expect(stock().quantity).toBe(4);
  });
});
