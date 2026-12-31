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
let products = [product];

vi.mock('next/server', async () => ({ ...(await vi.importActual<object>('next/server')), connection: async () => {} }));
vi.mock('@/lib/catalog/agentCatalog', () => ({
  getAgentCatalog: async () => products,
  brl: (c: number) => (c / 100).toFixed(2),
  SITE_URL: 'https://mikma.com.br',
}));
vi.mock('@/lib/settings/settings', () => ({
  getSettings: async () => withStoreDefaults({}),
  getPauseNoticeNow: async () => paused,
}));

const { GET } = await import('./route');
const { GET: llms } = await import('../llms.txt/route');
const { GET: feed } = await import('../feed/google.xml/route');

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

describe('catálogo que não carregou', () => {
  it('responde 503 sem cache, em vez de uma loja sem produtos', async () => {
    products = [];
    try {
      for (const get of [GET, llms, feed]) {
        const res = await get();
        expect(res.status).toBe(503);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
      }
    } finally {
      products = [product];
    }
  });
});
