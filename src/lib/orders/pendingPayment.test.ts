import { describe, expect, it } from 'vitest';

import { findPendingPayments, hasValidPix, pixExpiry } from './pendingPayment';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const later = new Date(NOW + 10 * 60_000).toISOString();
const earlier = new Date(NOW - 60_000).toISOString();

const pix = (id: string, expiresAt: unknown, status = 'pending_payment') => ({
  id,
  status,
  totalCents: 1000,
  payment: { method: 'pix', pixCopyPaste: '000201', expiresAt },
});
const card = (id: string, checkoutUrl?: string, status = 'pending_payment') => ({
  id,
  status,
  totalCents: 2000,
  payment: { method: 'card', checkoutUrl },
});

describe('pixExpiry', () => {
  it('lê ISO e Timestamp, e ignora lixo', () => {
    expect(pixExpiry(later)?.getTime()).toBe(Date.parse(later));
    expect(pixExpiry({ toDate: () => new Date(NOW) })?.getTime()).toBe(NOW);
    expect(pixExpiry('xyz')).toBeNull();
    expect(pixExpiry(undefined)).toBeNull();
  });
});

describe('hasValidPix', () => {
  it('só com código e dentro do prazo', () => {
    expect(hasValidPix(pix('a', later), NOW)).toBe(true);
    expect(hasValidPix(pix('a', earlier), NOW)).toBe(false);
    expect(hasValidPix({ ...pix('a', later), payment: { method: 'pix', expiresAt: later } }, NOW)).toBe(false);
    expect(hasValidPix(pix('a', later, 'payment_expired'), NOW)).toBe(false);
  });

  it('pedido de cartão sem PIX gerado: não tem PIX', () => {
    expect(hasValidPix(card('c', 'https://pay.example/x'), NOW)).toBe(false);
  });
});

describe('findPendingPayments', () => {
  it('acha o PIX válido e o cartão com página de pagamento', () => {
    const r = findPendingPayments([card('c1', 'https://pay.example/c1'), pix('p1', later)], NOW);
    expect(r.pix).toEqual({ id: 'p1', totalCents: 1000 });
    expect(r.card).toEqual({ id: 'c1', totalCents: 2000, checkoutUrl: 'https://pay.example/c1' });
  });

  it('cartão no próprio site (sem link), cancelado ou com link estranho: nada', () => {
    const r = findPendingPayments(
      [
        card('c1'),
        card('c2', 'https://pay.example/c2', 'cancelled'),
        card('c3', 'javascript:alert(1)'),
        pix('p1', earlier),
      ],
      NOW,
    );
    expect(r).toEqual({ pix: null, card: null });
  });

  it('fica com o mais recente de cada', () => {
    const r = findPendingPayments([card('novo', 'https://pay.example/n'), card('velho', 'https://pay.example/v')], NOW);
    expect(r.card?.id).toBe('novo');
  });
});
