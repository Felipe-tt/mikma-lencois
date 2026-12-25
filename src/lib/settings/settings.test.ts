import { describe, expect, it, vi } from 'vitest';

const doc = vi.hoisted(() => ({ data: {} as Record<string, unknown>, reads: 0 }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: () => ({
        get: async () => {
          doc.reads++;
          return { exists: true, data: () => ({ ...doc.data }) };
        },
      }),
    }),
  },
}));
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const { withPublicOffer, getSettings, getSettingsNow, clearSettingsCache } = await import('./settings');
const { STORE_DEFAULTS } = await import('./storeSettings');

describe('withPublicOffer', () => {
  const base = {
    ...STORE_DEFAULTS,
    freeShippingThresholdCents: 19900,
    freeShippingMaxLossCents: 50000,
    topbarText: 'Frete grátis acima de R$ 199',
  };

  it('com o caixa dentro do teto, o site anuncia o frete grátis normalmente', () => {
    expect(withPublicOffer(base, -1000)).toBe(base);
  });

  it('com o frete grátis suspenso, a oferta some do site', () => {
    const s = withPublicOffer(base, -60000);
    expect(s.freeShippingThresholdCents).toBe(0);
    expect(s.topbarText).toBe('');
  });

  it('a faixa de aviso que não fala de frete grátis continua', () => {
    expect(withPublicOffer({ ...base, topbarText: 'Entrega em 1h em Blumenau' }, -60000).topbarText).toBe(
      'Entrega em 1h em Blumenau',
    );
  });

  it('sem frete grátis configurado, nada muda', () => {
    const noFreeShipping = { ...base, freeShippingThresholdCents: 0, topbarText: 'Retirada grátis na loja' };
    expect(withPublicOffer(noFreeShipping, -60000)).toBe(noFreeShipping);
  });
});

describe('getSettingsNow', () => {
  it('o pagamento lê o valor salvo agora, mesmo com o cache de 1 min cheio', async () => {
    clearSettingsCache();
    doc.data = { pixDiscountPct: 10 };
    expect((await getSettings()).pixDiscountPct).toBe(10);
    doc.data = { pixDiscountPct: 5, salesPaused: true, salesPausedMessage: 'Voltamos segunda.' };
    expect((await getSettings()).pixDiscountPct).toBe(10); // cache da instância
    const now = await getSettingsNow();
    expect(now.settings.pixDiscountPct).toBe(5);
    expect(now.pausedNotice).toBeTruthy();
    // E renova o cache desta instância.
    expect((await getSettings()).pixDiscountPct).toBe(5);
  });

  it('clearSettingsCache faz a próxima leitura ir ao banco', async () => {
    doc.data = { pixDiscountPct: 7 };
    await getSettings();
    const before = doc.reads;
    await getSettings();
    expect(doc.reads).toBe(before);
    clearSettingsCache();
    await getSettings();
    expect(doc.reads).toBe(before + 1);
  });
});
