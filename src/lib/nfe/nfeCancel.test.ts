import { beforeEach, describe, expect, it, vi } from 'vitest';

const sefaz = vi.hoisted(() => ({ cancel: vi.fn(), consult: vi.fn(), voidNumberRange: vi.fn() }));
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('./sefaz', () => sefaz);
vi.mock('./serviceBase', async original => ({
  ...(await original<typeof import('./serviceBase')>()),
  loadContext: async () => ({ cert: {}, config: { ufEmitente: 'SC', cnpj: '00000000000000' } }),
}));

const { read, resetDb, seed } = await import('@/test/fakeFirestore');
const { cancelNfe } = await import('./nfeCancel');
const REASON = 'Cliente desistiu da compra';

beforeEach(() => {
  resetDb();
  seed('orders/o1', { nfe: { status: 'autorizada', chave: '4226', nProt: '1' } });
  sefaz.cancel.mockResolvedValue({ ok: false, motivo: 'sem resposta agora' });
});

describe('cancelar a nota', () => {
  it('SEFAZ muda no cancelamento e na consulta: não afirma que a nota continua valendo', async () => {
    sefaz.consult.mockResolvedValue({ kind: 'erro', motivo: 'sem resposta agora' });
    await expect(cancelNfe('o1', 'producao', REASON)).rejects.toThrow('pode ter sido cancelada');
    expect(read('orders/o1')).toMatchObject({ nfe: { status: 'autorizada' } });
  });
  it('recusa de verdade diz o motivo', async () => {
    sefaz.cancel.mockResolvedValue({ ok: false, motivo: '501 Prazo de cancelamento superior' });
    sefaz.consult.mockResolvedValue({ kind: 'autorizada', nProt: '1' });
    await expect(cancelNfe('o1', 'producao', REASON)).rejects.toThrow('501 Prazo');
  });
  it('resposta perdida, mas cancelada lá: fica cancelada aqui', async () => {
    sefaz.consult.mockResolvedValue({ kind: 'cancelada' });
    expect(await cancelNfe('o1', 'producao', REASON)).toBe('cancelada');
  });
});
