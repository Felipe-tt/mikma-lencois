import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { checkCorreiosContract, parseReaisAmount, quoteCorreiosContract, resetCorreiosToken } from './correiosContract';

const pkg = { weightKg: 1.5, heightCm: 20, widthCm: 40, lengthCm: 50 };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('parseReaisAmount', () => {
  it('lê vírgula decimal e milhar', () => {
    expect(parseReaisAmount('24,07')).toBe(2407);
    expect(parseReaisAmount('1.024,50')).toBe(102450);
    expect(parseReaisAmount('37.69')).toBe(3769);
    expect(parseReaisAmount(12.3)).toBe(1230);
    expect(parseReaisAmount(undefined)).toBe(0);
  });
});

describe('quoteCorreiosContract', () => {
  beforeEach(() => {
    resetCorreiosToken();
    vi.stubEnv('CORREIOS_CWS', 'loja:codigo');
    vi.stubEnv('CORREIOS_CARTAO', '0075520150');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sem credencial não chama a API', async () => {
    vi.stubEnv('CORREIOS_CWS', '');
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await quoteCorreiosContract('89042300', '01310100', pkg)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it('cota PAC e SEDEX com contrato e DR do token, e reaproveita o token', async () => {
    const urls: string[] = [];
    const f = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes('/token/')) {
        return json(
          { token: 't', expiraEm: '2099-01-01T10:00:00', cartaoPostagem: { contrato: '9912490489', dr: 68 } },
          201,
        );
      }
      if (url.includes('/preco/')) return json({ pcFinal: url.includes('03298') ? '24,07' : '37,69' });
      return json({ prazoEntrega: url.includes('03298') ? 5 : 1 });
    });
    vi.stubGlobal('fetch', f);
    const out = await quoteCorreiosContract('89042-300', '01310-100', pkg);
    expect(out).toEqual([
      { carrier: 'correios_pac', label: 'Correios PAC', priceCents: 2407, estimatedDays: 5, available: true },
      { carrier: 'correios_sedex', label: 'Correios SEDEX', priceCents: 3769, estimatedDays: 1, available: true },
    ]);
    const price = urls.find(u => u.includes('/preco/'))!;
    expect(price).toContain('nuContrato=9912490489');
    expect(price).toContain('nuDR=68');
    expect(price).toContain('psObjeto=1500');
    await quoteCorreiosContract('89042300', '01310100', pkg);
    expect(urls.filter(u => u.includes('/token/'))).toHaveLength(1);
  });

  it('token recusado devolve lista vazia', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({}, 401)),
    );
    expect(await quoteCorreiosContract('89042300', '01310100', pkg)).toEqual([]);
  });

  it('serviço com erro de preço fica de fora', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/token/')) {
          return json({ token: 't', expiraEm: '2099-01-01T10:00:00', cartaoPostagem: { contrato: '1', dr: 1 } }, 201);
        }
        if (url.includes('/preco/')) {
          return url.includes('03220') ? json({ msgs: ['erro'] }, 400) : json({ pcFinal: '30,00' });
        }
        return json({ prazoEntrega: 4 });
      }),
    );
    const out = await quoteCorreiosContract('89042300', '69005000', pkg);
    expect(out.map(o => o.carrier)).toEqual(['correios_pac']);
  });
});

describe('checkCorreiosContrato (monitor do site publicado)', () => {
  const tokenOk = () =>
    json({ token: 't', expiraEm: '2099-01-01T10:00:00', cartaoPostagem: { contrato: '9912490489', dr: 68 } }, 201);
  const quotes = (url: string) =>
    url.includes('/preco/') ? json({ pcFinal: url.includes('03298') ? '24,07' : '37,69' }) : json({ prazoEntrega: 5 });

  beforeEach(() => {
    resetCorreiosToken();
    vi.stubEnv('CORREIOS_CWS', 'loja:codigo');
    vi.stubEnv('CORREIOS_CARTAO', '0075520150');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sem o secret ou o cartão, avisa que não está configurado', async () => {
    vi.stubEnv('CORREIOS_CARTAO', '');
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await checkCorreiosContract('89042300', '01310100', pkg)).toEqual({
      configured: false,
      token: false,
      pacCents: 0,
      sedexCents: 0,
    });
    expect(f).not.toHaveBeenCalled();
  });

  it('com tudo certo, devolve o preço de PAC e SEDEX', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.includes('/token/') ? tokenOk() : quotes(url))),
    );
    expect(await checkCorreiosContract('89042300', '01310100', pkg)).toEqual({
      configured: true,
      token: true,
      pacCents: 2407,
      sedexCents: 3769,
    });
  });

  it('gera um token novo a cada conferência, mesmo com um guardado', async () => {
    const f = vi.fn(async (url: string) => (url.includes('/token/') ? tokenOk() : quotes(url)));
    vi.stubGlobal('fetch', f);
    await quoteCorreiosContract('89042300', '01310100', pkg);
    await checkCorreiosContract('89042300', '01310100', pkg);
    expect(f.mock.calls.filter(c => String(c[0]).includes('/token/'))).toHaveLength(2);
  });

  it('código recusado: avisa, e o token que já estava em uso continua valendo', async () => {
    let refuse = false;
    const f = vi.fn(async (url: string) => {
      if (url.includes('/token/')) return refuse ? json({}, 401) : tokenOk();
      return quotes(url);
    });
    vi.stubGlobal('fetch', f);
    await quoteCorreiosContract('89042300', '01310100', pkg);
    refuse = true;
    expect(await checkCorreiosContract('89042300', '01310100', pkg)).toEqual({
      configured: true,
      token: false,
      pacCents: 0,
      sedexCents: 0,
    });
    // Cotação de cliente logo depois: sai com o token guardado, sem pedir outro.
    const before = f.mock.calls.length;
    expect((await quoteCorreiosContract('89042300', '01310100', pkg)).map(o => o.priceCents)).toEqual([2407, 3769]);
    expect(f.mock.calls.slice(before).some(c => String(c[0]).includes('/token/'))).toBe(false);
  });

  it('token certo mas cotação recusada: preço zerado', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.includes('/token/') ? tokenOk() : json({ msgs: ['erro'] }, 400))),
    );
    expect(await checkCorreiosContract('89042300', '01310100', pkg)).toEqual({
      configured: true,
      token: true,
      pacCents: 0,
      sedexCents: 0,
    });
  });
});
