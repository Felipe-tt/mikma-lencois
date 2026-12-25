import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { chooseShipping, type VerifiedCart } from '@/lib/orders/placeOrder';
import type { StoreSettings } from '@/lib/settings/storeSettings';

import { resetCorreiosToken } from './correiosContract';
import { computeShippingOptions } from './shippingPricing';
import {
  resetShippingQuoteCache,
  shippingQuoteCacheStats,
  cachedCarrierQuote,
  shippingQuoteKey,
} from './shippingQuoteCache';

/**
 * Cache das cotações das transportadoras, com Redis falso e fetch falso.
 * O que importa: a mesma cotação não chama a transportadora de novo, mas
 * toda regra da loja (frete grátis, cupom, caixa de frete, prazo de postagem,
 * Uber) continua valendo na hora; e sem Redis tudo segue como antes.
 */
const fake = vi.hoisted(() => {
  const store = new Map<string, { value: unknown; ex?: number }>();
  const state = { mode: 'ok' as 'ok' | 'down' | 'slow', gets: 0, sets: 0 };
  const client = {
    async get(key: string) {
      state.gets++;
      if (state.mode === 'down') throw new Error('quota');
      if (state.mode === 'slow') return new Promise(() => {});
      const hit = store.get(key);
      // Como o @upstash/redis: devolve o JSON já convertido.
      return hit ? JSON.parse(hit.value as string) : null;
    },
    async set(key: string, value: string, opts?: { ex?: number }) {
      state.sets++;
      if (state.mode === 'down') throw new Error('quota');
      if (state.mode === 'slow') return new Promise(() => {});
      store.set(key, { value, ex: opts?.ex });
      return 'OK';
    },
  };
  return { store, state, client };
});

vi.mock('@/lib/platform/redis', async orig => ({
  ...(await orig<typeof import('@/lib/platform/redis')>()),
  redis: fake.client,
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) }) },
}));
const uber = vi.hoisted(() => ({ quotes: 0 }));
vi.mock('@/lib/shipping/uberDirect', () => ({
  uberDirectConfigured: () => true,
  getUberToken: async () => 'uber-token',
  buildUberAddress: () => '{}',
  uberQuote: async () => {
    uber.quotes++;
    return { feeCents: 1500 + uber.quotes, quoteId: `q${uber.quotes}` };
  },
}));
vi.mock('@/lib/shipping/shippingLedger', async orig => ({
  ...(await orig<typeof import('./shippingLedger')>()),
  getShippingLedgerBalanceCents: async () => 100_000,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const settings = {
  originCep: '89042300',
  originLat: -26.87,
  originLng: -49.08,
  localDeliveryRadiusKm: 10,
  freeShippingThresholdCents: 0,
  freeShippingMaxLossCents: 0,
} as StoreSettings;
const melhorEnvioRows = [
  { id: 1, name: 'PAC', price: '27.50', custom_price: '27.50', delivery_time: 7, custom_delivery_time: 7 },
  { id: 2, name: 'SEDEX', price: '41.80', custom_price: '41.80', delivery_time: 3, custom_delivery_time: 3 },
  { id: 7, name: '.Package', price: '29.90', custom_price: '29.90', delivery_time: 6, custom_delivery_time: 6 },
];

const calls = { correios: 0, me: 0 };
let carrierDelayMs = 0;
let correiosResponds: (kind: string, service: string) => Response;
let melhorEnvioResponds: () => Response;
const contractOk = (kind: string, service: string) =>
  kind === 'preco'
    ? json({ pcFinal: service === '03298' ? '24,07' : '37,69' })
    : json({ prazoEntrega: service === '03298' ? 5 : 1 });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function stubFetch(local = false) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('viacep.com.br')) {
        return local ? json({ logradouro: 'Rua X', localidade: 'Blumenau', uf: 'SC' }) : json({ erro: true });
      }
      if (url.includes('nominatim')) return json([{ lat: '-26.88', lon: '-49.07' }]);
      if (url.includes('/token/v1/autentica/cartaopostagem')) {
        return json(
          { token: 't', expiraEm: '2099-01-01T10:00:00', cartaoPostagem: { contrato: '9912490489', dr: 68 } },
          201,
        );
      }
      const m = url.match(/api\.correios\.com\.br\/(preco|prazo)\/v1\/nacional\/(\d{5})/);
      if (m) {
        if (m[1] === 'preco') calls.correios++;
        await sleep(carrierDelayMs);
        return correiosResponds(m[1], m[2]);
      }
      if (url.includes('melhorenvio.com.br')) {
        calls.me++;
        await sleep(carrierDelayMs);
        return melhorEnvioResponds();
      }
      throw new Error(`chamada não simulada: ${url}`);
    }),
  );
}

const summary = (r: Awaited<ReturnType<typeof computeShippingOptions>>) =>
  r.options.map(o => [o.carrier, o.priceCents, o.realPriceCents, o.estimatedDays]);
const quote = (cep = '01310100', value = 39990, kg = 1.5, s: StoreSettings = settings, base?: number) =>
  computeShippingOptions(cep, s, value, kg, undefined, base ?? value);

beforeEach(() => {
  resetCorreiosToken();
  resetShippingQuoteCache();
  fake.store.clear();
  fake.state.mode = 'ok';
  fake.state.gets = fake.state.sets = 0;
  calls.correios = calls.me = 0;
  uber.quotes = 0;
  carrierDelayMs = 0;
  correiosResponds = contractOk;
  melhorEnvioResponds = () => json(melhorEnvioRows);
  vi.stubEnv('CORREIOS_CWS', 'loja:codigo');
  vi.stubEnv('CORREIOS_CARTAO', '0075520150');
  vi.stubEnv('MELHOR_ENVIO_TOKEN', 'token');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('cache das cotações das transportadoras', () => {
  it('a mesma cotação repetida não chama a transportadora de novo e sai igual', async () => {
    const a = await quote();
    expect([calls.correios, calls.me]).toEqual([2, 1]);
    const b = await quote();
    expect([calls.correios, calls.me]).toEqual([2, 1]);
    expect(summary(b)).toEqual(summary(a));
    expect(shippingQuoteCacheStats()).toMatchObject({ l1Hit: 2, miss: 2 });
  });

  it('guarda no Redis por 6 h só preço e prazo crus, sem CEP na chave', async () => {
    await quote();
    await sleep(0);
    expect(fake.store.size).toBe(2);
    for (const [key, { value, ex }] of fake.store) {
      expect(ex).toBe(6 * 3600);
      expect(key).toMatch(/^frete:v1:(correios|melhorenvio):prod:[0-9a-f]{64}$/);
      expect(key).not.toContain('01310100');
      for (const o of JSON.parse(value as string)) {
        expect(Object.keys(o).sort()).toEqual(expect.arrayContaining(['carrier', 'priceCents', 'estimatedDays']));
      }
      expect(value).not.toContain('realPriceCents');
    }
  });

  it('outra instância (memória vazia) usa o que está no Redis', async () => {
    await quote();
    await sleep(0);
    resetShippingQuoteCache();
    const b = await quote();
    expect([calls.correios, calls.me]).toEqual([2, 1]);
    expect(shippingQuoteCacheStats()).toMatchObject({ redisHit: 2, miss: 0 });
    expect(b.options.find(o => o.carrier === 'correios_pac')).toMatchObject({ priceCents: 2407 });
  });

  it('mudar peso, valor declarado ou CEP cota de novo', async () => {
    await quote();
    await quote('01310100', 39990, 2.5);
    expect([calls.correios, calls.me]).toEqual([4, 2]);
    // O contrato não manda o valor: só o Melhor Envio (seguro) cota de novo.
    await quote('01310100', 49990, 2.5);
    expect([calls.correios, calls.me]).toEqual([4, 3]);
    await quote('04538133', 49990, 2.5);
    expect([calls.correios, calls.me]).toEqual([6, 4]);
    expect(
      shippingQuoteKey({
        carrier: 'melhorenvio',
        sandbox: false,
        fromCep: '1',
        toCep: '01310-100',
        pkg: { weightKg: 1, heightCm: 1, widthCm: 1, lengthCm: 1 },
        services: 's',
        declaredValueCents: 1,
      }),
    ).not.toBe(
      shippingQuoteKey({
        carrier: 'melhorenvio',
        sandbox: true,
        fromCep: '1',
        toCep: '01310100',
        pkg: { weightKg: 1, heightCm: 1, widthCm: 1, lengthCm: 1 },
        services: 's',
        declaredValueCents: 1,
      }),
    );
  });

  it('erro, lista vazia e resposta incompleta não são guardados', async () => {
    correiosResponds = () => json({ msgs: ['fora'] }, 503);
    melhorEnvioResponds = () => json({}, 503);
    await quote();
    await quote();
    expect([calls.correios, calls.me]).toEqual([4, 2]);
    // Só o PAC respondeu: o SEDEX volta a ser tentado na próxima cotação.
    correiosResponds = (kind, service) => (service === '03220' ? json({}, 500) : contractOk(kind, service));
    melhorEnvioResponds = () => json([]);
    await quote();
    await quote();
    expect([calls.correios, calls.me]).toEqual([8, 4]);
    await sleep(0);
    expect(fake.store.size).toBe(0);
  });

  it('preço zero da transportadora não é guardado', async () => {
    const fetcher = vi.fn(async () => [{ carrier: 'x', label: 'x', priceCents: 0, estimatedDays: 3, available: true }]);
    const k = {
      carrier: 'melhorenvio' as const,
      sandbox: false,
      fromCep: '89042300',
      toCep: '01310100',
      pkg: { weightKg: 1, heightCm: 1, widthCm: 1, lengthCm: 1 },
      services: 's',
    };
    await cachedCarrierQuote(k, fetcher, { cacheable: () => true });
    await cachedCarrierQuote(k, fetcher, { cacheable: () => true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('Redis fora do ar ou sem quota: cota direto, sem erro, e para de tentar por um tempo', async () => {
    fake.state.mode = 'down';
    const a = await quote();
    expect(a.options.find(o => o.carrier === 'correios_pac')).toMatchObject({ priceCents: 2407 });
    expect(shippingQuoteCacheStats().erro).toBeGreaterThan(0);
    const gets = fake.state.gets;
    await quote('01310100', 39990, 3);
    expect(fake.state.gets).toBe(gets);
  });

  it('Redis lento: desiste em 400 ms e cota direto', async () => {
    fake.state.mode = 'slow';
    const t = Date.now();
    const a = await quote();
    expect(Date.now() - t).toBeLessThan(1500);
    expect(a.options.find(o => o.carrier === 'correios_sedex')).toMatchObject({ priceCents: 3769 });
  });

  it('Redis com lixo na chave: ignora e cota de novo', async () => {
    await quote();
    await sleep(0);
    for (const k of fake.store.keys()) {
      fake.store.set(k, {
        value: JSON.stringify([{ carrier: 'correios_pac', label: 'x', priceCents: -1, estimatedDays: 1 }]),
      });
    }
    resetShippingQuoteCache();
    await quote();
    expect([calls.correios, calls.me]).toEqual([4, 2]);
  });

  it('duas cotações iguais ao mesmo tempo chamam a transportadora uma vez só', async () => {
    carrierDelayMs = 50;
    const [a, b] = await Promise.all([quote(), quote()]);
    expect([calls.correios, calls.me]).toEqual([2, 1]);
    expect(summary(a)).toEqual(summary(b));
    // Cada uma recebe as próprias opções (computeShippingOptions altera os objetos).
    expect(a.options[0]).not.toBe(b.options[0]);
  });

  it('regras da loja mudam na hora mesmo com a cotação guardada', async () => {
    await quote();
    // Frete grátis ligado no painel: zera na hora, custo real é o guardado.
    const free = await quote('01310100', 39990, 1.5, { ...settings, freeShippingThresholdCents: 30000 });
    expect(free.freeShipping).toBe(true);
    expect(free.options.find(o => o.carrier === 'correios_pac')).toMatchObject({
      priceCents: 0,
      realPriceCents: 2407,
    });
    // Cupom derruba a base abaixo do mínimo: volta a cobrar.
    const coupon = await quote('01310100', 39990, 1.5, { ...settings, freeShippingThresholdCents: 30000 }, 25000);
    expect(coupon.freeShipping).toBe(false);
    expect(coupon.options.find(o => o.carrier === 'correios_pac')).toMatchObject({ priceCents: 2407 });
    // Caixa de frete estourada: frete grátis suspenso.
    const box = await computeShippingOptions(
      '01310100',
      { ...settings, freeShippingThresholdCents: 30000, freeShippingMaxLossCents: 1000 },
      39990,
      1.5,
      -5000,
      39990,
    );
    expect(box.freeShipping).toBe(false);
    // Dias para postar entram na hora, sobre o prazo cru guardado.
    const handling = await quote('01310100', 39990, 1.5, { ...settings, handlingDays: 2 });
    expect(handling.options.find(o => o.carrier === 'correios_pac')).toMatchObject({
      estimatedDays: 7,
      transitDays: 5,
    });
    const noHandling = await quote();
    expect(noHandling.options.find(o => o.carrier === 'correios_pac')).toMatchObject({
      estimatedDays: 5,
      priceCents: 2407,
    });
    expect([calls.correios, calls.me]).toEqual([2, 1]);
  });

  it('Uber e retirada nunca vêm do cache', async () => {
    stubFetch(true);
    const a = await quote('89010000');
    const b = await quote('89010000');
    expect(uber.quotes).toBe(2);
    expect(a.options.find(o => o.carrier === 'uber_direct')?.quoteId).toBe('q1');
    expect(b.options.find(o => o.carrier === 'uber_direct')?.quoteId).toBe('q2');
    expect(b.options.some(o => o.carrier === 'pickup')).toBe(true);
    await sleep(0);
    for (const { value } of fake.store.values()) expect(value).not.toMatch(/uber|pickup/);
  });

  it('o preço mostrado na cotação é o mesmo cobrado no pedido', async () => {
    const shown = await quote('01310100', 39990, 1.5, settings);
    const cart = { productsCents: 39990, totalWeightKg: 1.5 } as VerifiedCart;
    const chosen = await chooseShipping('01310100', 'correios_sedex', settings as never, cart, 0);
    if (!('matchedShipping' in chosen)) throw new Error('frete não escolhido');
    expect(chosen.matchedShipping.priceCents).toBe(shown.options.find(o => o.carrier === 'correios_sedex')!.priceCents);
    expect([calls.correios, calls.me]).toEqual([2, 1]);
  });

  it('cotação repetida com transportadora lenta (1,5 s) sai na hora', async () => {
    carrierDelayMs = 1500;
    let t = performance.now();
    await quote();
    const first = performance.now() - t;
    t = performance.now();
    await quote();
    const repeated = performance.now() - t;
    expect(first).toBeGreaterThanOrEqual(1400);
    expect(repeated).toBeLessThan(100);
  });
});
