import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/settings', () => ({ getSettings: vi.fn() }));

const { avisoDoStatus, trocasSemConfirmacao } = await import('./avisarCliente');

describe('avisoDoStatus', () => {
  it('cada status pede o seu e-mail', () => {
    expect(avisoDoStatus({ status: 'aprovada' })).toBe('aprovada');
    expect(avisoDoStatus({ status: 'recusada' })).toBe('recusada');
    expect(avisoDoStatus({ status: 'concluida' })).toBe('concluida');
    expect(avisoDoStatus({ status: 'solicitada' })).toBe('recebida');
  });
  it('entregue no balcão: avisa que chegou', () => {
    expect(avisoDoStatus({ status: 'aprovada', recebidaEm: '2026-11-12T15:00:00Z' })).toBe('chegou');
  });
});

describe('trocasSemConfirmacao', () => {
  const agora = Date.parse('2026-12-05T12:00:00Z');
  const min = (n: number) => new Date(agora - n * 60_000).toISOString();

  it('pega só quem passou de 10 min sem o e-mail, até 3 dias', () => {
    expect(trocasSemConfirmacao([
      { id: 'nova', createdAt: min(5) },
      { id: 'falhou', createdAt: min(30) },
      { id: 'avisada', createdAt: min(30), avisos: { recebida: min(29) } },
      { id: 'antiga', createdAt: min(5 * 24 * 60) },
      { id: 'sem-data' },
    ], agora)).toEqual(['falhou']);
  });
});
