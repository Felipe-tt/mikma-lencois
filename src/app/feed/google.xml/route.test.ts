import { describe, expect, it, vi } from 'vitest';

import { productOfferJsonLd } from '@/lib/content/seo';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { interestFreeHint } from '@/lib/payments/orderPricing';
import { withStoreDefaults } from '@/lib/settings/storeSettings';

import { GET } from './route';

const settings = withStoreDefaults({ pixDiscountThresholdCents: 180000, pixDiscountPct: 10 });
const product = {
  id: 'lencol-casal',
  name: 'Lençol com elástico',
  description: 'Malha',
  category: 'Lençóis',
  url: 'https://mikma.com.br/produtos/lencol-casal',
  images: [],
  priceCents: 18990,
  material: 'Malha',
  composition: '100% algodão',
  variants: [{ sku: 'lencol-casal_v1', size: 'Casal', sizeKey: 'casal', color: 'Branco', inStock: true }],
};

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('@/lib/catalog/agentCatalog', () => ({
  getAgentCatalog: async () => [product],
  brl: (c: number) => (c / 100).toFixed(2),
  SITE_URL: 'https://mikma.com.br',
}));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => settings, getPauseNoticeNow: async () => null }));

describe('preço enviado ao Google', () => {
  // O que a BuyBox mostra em destaque para 1 unidade (preço do cartão).
  const shown = interestFreeHint(product.priceCents, publicCardFees(settings)).totalCents;
  const shownBrl = (shown / 100).toFixed(2);

  it('o preço do cartão passa do preço do PIX (taxa repassada)', () => {
    expect(shown).toBeGreaterThan(product.priceCents);
  });

  it('feed: g:price é o preço do cartão da página, sem sale_price', async () => {
    const xml = await (await GET()).text();
    expect(xml).toContain(`<g:price>${shownBrl} BRL</g:price>`);
    expect(xml).not.toContain('sale_price');
  });

  it('JSON-LD: Offer.price igual ao da página e ao do feed', () => {
    const offer = productOfferJsonLd({
      url: product.url,
      priceCents: product.priceCents,
      cardFees: publicCardFees(settings),
      sellable: true,
      now: new Date('2026-12-17T12:00:00Z'),
    });
    expect(offer.price).toBe(shownBrl);
    expect(offer.priceValidUntil).toBe('2027-12-17');
  });
});
