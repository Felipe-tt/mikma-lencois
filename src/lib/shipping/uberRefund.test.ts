import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn() }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn() }));
vi.mock('@/lib/email/deliveryStatusEmail', () => ({ notifyCustomerDeliveryStatus: vi.fn() }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: vi.fn() }));
vi.mock('@/lib/shipping/shippingPricing', () => ({ geocodeCep: vi.fn() }));
vi.mock('@/lib/shipping/routing', () => ({ fetchRoute: vi.fn() }));
vi.mock('@/lib/shipping/uberDirect', () => ({ uberGetDelivery: vi.fn() }));
vi.mock('@/lib/shipping/uberProof', () => ({ saveUberProof: vi.fn() }));
const { parseUberRefund } = await import('./uberDeliverySync');

describe('parseUberRefund', () => {
  it('resume o reembolso do exemplo da Uber', () => {
    expect(
      parseUberRefund({
        id: 'r1',
        created_at: '2023-07-06T05:09:07.173Z',
        currency_code: 'BRL',
        total_uber_refund: 11500,
        total_partner_refund: 4000,
        refund_order_items: [
          {
            reason: 'UBER_DAMAGED_ITEM',
            party_at_fault: 'UBER',
            refund_items: [{ name: 'Jogo de cama', quantity: 2 }],
          },
        ],
      }),
    ).toEqual({
      id: 'r1',
      at: '2023-07-06T05:09:07.173Z',
      currency: 'BRL',
      uberCents: 11500,
      partnerCents: 4000,
      reasons: [{ reason: 'UBER_DAMAGED_ITEM', faultOf: 'UBER', items: ['2x Jogo de cama'] }],
    });
  });
  it('valores estranhos viram zero e sem id não há reembolso', () => {
    expect(parseUberRefund({ id: 'r2', total_uber_refund: -5, total_partner_refund: 'x' })).toMatchObject({
      uberCents: 0,
      partnerCents: 0,
      reasons: [],
    });
    expect(parseUberRefund({ total_uber_refund: 100 })).toBeNull();
    expect(parseUberRefund(undefined)).toBeNull();
  });
});
