import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withStoreDefaults } from '@/lib/settings/storeSettings';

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
let paused: string | null = null;

vi.mock('next/server', async () => ({ ...(await vi.importActual<object>('next/server')), connection: async () => {} }));
vi.mock('@/lib/catalog/agentCatalog', () => ({
  getAgentCatalog: async () => [product],
  brl: (c: number) => (c / 100).toFixed(2),
  SITE_URL: 'https://mikma.com.br',
}));
vi.mock('@/lib/settings/settings', () => ({
  getSettings: async () => withStoreDefaults({}),
  getPauseNoticeNow: async () => paused,
}));

const { GET } = await import('./route');
const { GET: llms } = await import('../llms.txt/route');

describe('catalogo.json e llms.txt com compras pausadas', () => {
  beforeEach(() => {
    paused = null;
  });

  it('sem pausa: disponibilidade do estoque', async () => {
    const body = await (await GET()).json();
    expect(body.products[0].variants[0].inStock).toBe(true);
    expect(await (await llms()).text()).toContain('tamanhos disponíveis: Casal');
  });

  it('pausadas: nada aparece disponível', async () => {
    paused = 'Voltamos segunda.';
    const body = await (await GET()).json();
    expect(body.products[0].variants[0].inStock).toBe(false);
    const txt = await (await llms()).text();
    expect(txt).not.toContain('tamanhos disponíveis');
    expect(txt).toContain('compras pausadas no momento');
  });
});
