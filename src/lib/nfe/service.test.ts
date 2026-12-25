import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Ciclo da nota com um Firestore em memória e a SEFAZ simulada: o que o
 * serviço grava em cada resposta (número já usado, devolução espelhada).
 */

type Data = Record<string, unknown>;
const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  settings: {} as Record<string, unknown>,
  authorize: [] as unknown[],
  consult: [] as string[],
  consultRes: [] as unknown[],
  sent: [] as unknown[],
  certValidTo: undefined as string | undefined,
  municipio: [] as unknown[],
}));
const DELETE = Symbol('delete');

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE, serverTimestamp: () => 'agora' } }));
vi.mock('@sentry/nextjs', () => ({ captureMessage: () => {}, captureException: () => {} }));
vi.mock('@/lib/platform/piiCrypto', () => ({ withPii: (d: unknown) => d ?? {} }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => h.settings }));
vi.mock('./certificate', () => ({
  loadCertificate: async () => ({
    pfx: Buffer.from('x'),
    password: 'x',
    ...(h.certValidTo ? { info: { validTo: h.certValidTo } } : {}),
  }),
}));
vi.mock('./ibge', () => ({ municipioDoCep: async () => h.municipio.shift() ?? { ibge: '3550308' } }));
vi.mock('./sefaz', () => ({
  authorize: async (_e: unknown, _c: unknown, _u: unknown, _n: unknown, nfe: unknown) => {
    h.sent.push(nfe);
    return h.authorize.shift();
  },
  consult: async (_e: unknown, _c: unknown, _u: unknown, _n: unknown, chave: string) => {
    h.consult.push(chave);
    if (h.consultRes.length) return h.consultRes.shift();
    return { kind: 'autorizada', nProt: '342260000000999', protNFe: { infProt: { chNFe: chave } } };
  },
  cancel: async () => ({ ok: true }),
  inutilizar: async () => ({ ok: true }),
}));
vi.mock('@/lib/firebase/admin', () => {
  const getPath = (o: unknown, path: string) =>
    path.split('.').reduce<unknown>((v, k) => (v as Data | undefined)?.[k], o);
  const setPath = (o: Data, path: string, value: unknown) => {
    const keys = path.split('.');
    let cur = o;
    for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {}) as Data;
    if (value === DELETE) delete cur[keys.at(-1)!];
    else cur[keys.at(-1)!] = value;
  };
  const merge = (a: Data, b: Data): Data => {
    for (const [k, v] of Object.entries(b)) {
      a[k] =
        v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object'
          ? merge(a[k] as Data, v as Data)
          : v;
    }
    return a;
  };
  const ref = (path: string) => ({
    path,
    collection: (c: string) => col(`${path}/${c}`),
    get: async () => {
      const d = h.docs.get(path);
      return { exists: !!d, data: () => (d ? structuredClone(d) : undefined), get: (f: string) => getPath(d, f) };
    },
    set: async (data: Data, opts?: { merge?: boolean }) => {
      h.docs.set(path, opts?.merge ? merge(h.docs.get(path) ?? {}, structuredClone(data)) : structuredClone(data));
    },
    update: async (data: Data) => {
      const d = h.docs.get(path);
      if (!d) throw new Error(`update em documento que não existe: ${path}`);
      for (const [k, v] of Object.entries(data)) setPath(d, k, v === DELETE ? DELETE : structuredClone(v));
    },
  });
  const col = (path: string) => ({
    doc: (id = Math.random().toString(36).slice(2)) => ref(`${path}/${id}`),
    // Só igualdade, que é o que o serviço usa nas buscas.
    where: (field: string, _op: '==', value: unknown) => ({
      limit: () => ({
        get: async () => ({
          docs: [...h.docs.keys()]
            .filter(
              p =>
                p.startsWith(`${path}/`) &&
                !p.slice(path.length + 1).includes('/') &&
                getPath(h.docs.get(p), field) === value,
            )
            .map(p => ({ id: p.slice(path.length + 1), ref: ref(p), get: (f: string) => getPath(h.docs.get(p), f) })),
        }),
      }),
    }),
  });
  type Ref = ReturnType<typeof ref>;
  return {
    adminAuth: { getUser: async () => ({ email: 'cliente@ex.com' }) },
    adminDb: {
      collection: col,
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          get: (r: Ref) => r.get(),
          set: (r: Ref, d: Data, o?: { merge?: boolean }) => {
            void r.set(d, o);
          },
          update: (r: Ref, d: Data) => {
            void r.update(d);
          },
        }),
    },
  };
});

const { issueNfe, issueNfeDevolucao, inutilizeNfe, retryNfePassageira, warnStaleNfeErrors } = await import('./service');
const { buildNfe, chaveAcesso } = await import('./payload');
const { nfeConfigFrom } = await import('./config');

const store = {
  storeName: 'Mikma Lençóis',
  storeState: 'SC',
  storeCity: 'Blumenau',
  storeAddress: 'Rua das Flores',
  storeNumber: '10',
  storeNeighborhood: 'Centro',
  storeCep: '89010-100',
  storePhone: '(47) 3333-4444',
  storeEmail: 'contato@mikma.com.br',
  nfeRazaoSocial: 'MIKMA COMERCIO LTDA',
  nfeIe: '255520060',
  nfeCnpj: '29966649000143',
  // Reforma já valendo para o teste (hoje é 2026).
  nfeRtcInicio: '2026-01-01',
  nfePIBSSN: '0,1',
  nfePCBSSN: '3,65',
};
const items = [
  { sku: 'p1_queen', productName: 'Jogo de cama Queen', quantity: 2, unitPrice: 18990 },
  { sku: 'p2_v1', productName: 'Fronha', quantity: 1, unitPrice: 3333 },
];
const pedido = {
  userId: 'u1',
  status: 'paid',
  items,
  productsCents: 41313,
  shippingCents: 2500,
  totalCents: 43813,
  address: {
    cep: '01310-100',
    street: 'Av Paulista',
    number: '1000',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
  payment: { method: 'pix' },
  delivery: { carrier: 'correios_pac' },
};
const order = (id: string) => h.docs.get(`orders/${id}`) as Data & { nfeTeste: Data };

beforeEach(() => {
  h.docs.clear();
  h.authorize = [];
  h.consult = [];
  h.consultRes = [];
  h.sent = [];
  h.certValidTo = undefined;
  h.municipio = [];
  h.settings = { ...store };
  h.docs.set('users/u1', { name: 'Maria da Silva', cpf: '52998224725', email: 'maria@ex.com', phone: '47999990000' });
});

describe('rejeição 539: série e número já têm outra nota', () => {
  const tentativaAnterior = (orderId: string, numero: number) => {
    const cfg = nfeConfigFrom(store);
    const dhEmi = '2026-12-01T10:00:00-03:00';
    const chave = chaveAcesso('SC', dhEmi, cfg.cnpj, 1, numero, '11112222');
    const { nfe } = buildNfe({ id: orderId, ...pedido }, { name: 'Maria', cpf: '52998224725' }, cfg, {
      numero,
      serie: 1,
      cNF: '11112222',
      dhEmi,
      homologacao: true,
      cMunDest: '3550308',
    });
    h.docs.set(`orders/${orderId}/nfeDocs/${chave}`, { environment: 'homologacao', nfe: JSON.stringify(nfe) });
    return chave;
  };
  const erro = (numero: number) => ({
    environment: 'homologacao',
    status: 'erro',
    attempt: 1,
    numero,
    serie: 1,
    cMunDest: '3550308',
    requestedAt: '2026-12-01T13:00:00.000Z',
    updatedAt: '2026-12-01T13:00:00.000Z',
    mensagem: 'Rejeitada pela SEFAZ: Falha',
  });

  it('a chave é de uma tentativa anterior deste pedido: adota essa nota (consulta e autoriza)', async () => {
    const anterior = tentativaAnterior('o1', 5);
    h.docs.set('orders/o1', { ...pedido, nfeTeste: erro(5) });
    h.authorize = [
      {
        kind: 'numero_usado',
        chaveExistente: anterior,
        motivo: 'Rejeição: Duplicidade de NF-e, com diferença na Chave de Acesso',
      },
    ];
    expect(await issueNfe('o1', 'homologacao')).toBe('autorizada');
    const rec = order('o1').nfeTeste;
    expect(rec).toMatchObject({
      status: 'autorizada',
      chave: anterior,
      cNF: '11112222',
      dhEmi: '2026-12-01T10:00:00-03:00',
      numero: 5,
      nProt: '342260000000999',
    });
    expect(h.consult).toEqual([anterior]);
  });

  it('a chave é de outra nota: erro marcado, sem inutilizar, e a próxima tentativa usa número novo', async () => {
    h.docs.set('orders/o1', { ...pedido, nfeTeste: erro(5) });
    h.docs.set('secureConfig/nfeNumeracao', { homologacao: { serie: 1, proximo: 9 } });
    h.authorize = [
      {
        kind: 'numero_usado',
        chaveExistente: '42261229966649000143550010000000051999999990',
        motivo: 'Rejeição: Duplicidade de NF-e',
      },
    ];
    expect(await issueNfe('o1', 'homologacao')).toBe('erro');
    expect(order('o1').nfeTeste).toMatchObject({ status: 'erro', numero: 5, numeroUsado: true });
    expect(String(order('o1').nfeTeste.mensagem)).toMatch(/já é de outra nota/);
    await expect(inutilizeNfe('o1', 'homologacao')).rejects.toThrow(/outra nota/);

    h.authorize = [{ kind: 'autorizada', nProt: '342260000001000', xml: '<nfeProc/>' }];
    expect(await issueNfe('o1', 'homologacao')).toBe('autorizada');
    expect(order('o1').nfeTeste).toMatchObject({ status: 'autorizada', numero: 9 });
    expect(order('o1').nfeTeste.numeroUsado).toBeUndefined();
  });

  it('rejeição comum continua reusando o mesmo número', async () => {
    h.docs.set('orders/o1', { ...pedido, nfeTeste: erro(5) });
    h.docs.set('secureConfig/nfeNumeracao', { homologacao: { serie: 1, proximo: 9 } });
    h.authorize = [{ kind: 'rejeitada', cStat: '?', motivo: 'Rejeição: Falha no Schema XML' }];
    expect(await issueNfe('o1', 'homologacao')).toBe('erro');
    expect(order('o1').nfeTeste).toMatchObject({
      status: 'erro',
      numero: 5,
      mensagem: 'Rejeitada pela SEFAZ: Rejeição: Falha no Schema XML',
    });
  });
});

describe('nota de devolução espelha o IBS/CBS da venda', () => {
  const vendaAutorizada = (orderId: string, cfg: ReturnType<typeof nfeConfigFrom>, dhEmi: string) => {
    const chave = chaveAcesso('SC', dhEmi, cfg.cnpj, 1, 3, '33334444');
    const { nfe } = buildNfe({ id: orderId, ...pedido }, { name: 'Maria', cpf: '52998224725' }, cfg, {
      numero: 3,
      serie: 1,
      cNF: '33334444',
      dhEmi,
      homologacao: true,
      cMunDest: '3550308',
    });
    h.docs.set(`orders/${orderId}/nfeDocs/${chave}`, { environment: 'homologacao', nfe: JSON.stringify(nfe) });
    h.docs.set(`orders/${orderId}`, {
      ...pedido,
      status: 'delivered',
      nfeTeste: {
        environment: 'homologacao',
        status: 'autorizada',
        attempt: 1,
        numero: 3,
        serie: 1,
        chave,
        dhEmi,
        cMunDest: '3550308',
        requestedAt: 'x',
        updatedAt: 'x',
      },
    });
    h.docs.set('returns/r1', { orderId, status: 'concluida', type: 'troca', items: [items[0]] });
    return chave;
  };
  const enviada = () => (h.sent.at(-1) as { NFe: { infNFe: Record<string, any> } }).NFe.infNFe;

  it('com as alíquotas da venda, mesmo com a configuração mudada depois', async () => {
    const refChave = vendaAutorizada('o2', nfeConfigFrom({ ...store, nfePCBSSN: '2' }), '2026-12-02T10:00:00-03:00');
    h.authorize = [{ kind: 'autorizada', nProt: '342260000002000', xml: '<nfeProc/>' }];
    expect(await issueNfeDevolucao('o2', 'r1', 'homologacao')).toBe('autorizada');
    const n = enviada();
    expect(n.ide).toMatchObject({ finNFe: 4, tpNF: 0, NFref: { refNFe: refChave } });
    expect(n.det).toHaveLength(1);
    expect(n.det[0].imposto.IBSCBS.gTribSN.gCBSSN.pCBSSN).toBe('2.0000');
    expect(n.total.IBSCBSTot.gTribSN.vCBSSN).toBe(n.det[0].imposto.IBSCBS.gTribSN.gCBSSN.vCBSSN);
  });

  it('venda de antes da reforma: devolução sem o grupo, mesmo sem alíquota configurada', async () => {
    vendaAutorizada('o3', nfeConfigFrom({ ...store, nfeRtcInicio: '2030-01-01' }), '2026-12-02T10:00:00-03:00');
    h.settings = { ...store, nfePIBSSN: '', nfePCBSSN: '' };
    h.authorize = [{ kind: 'autorizada', nProt: '342260000003000', xml: '<nfeProc/>' }];
    expect(await issueNfeDevolucao('o3', 'r1', 'homologacao')).toBe('autorizada');
    const n = enviada();
    expect('IBSCBS' in n.det[0].imposto).toBe(false);
    expect(n.det[0].prod.cAtivSN).toBe('01');
    expect(n.total.IBSCBSTot).toBeUndefined();
  });
});

describe('nota de devolução só das peças vendidas', () => {
  const venda = (orderId: string, extra: Data = {}) => {
    const cfg = nfeConfigFrom(store);
    const dhEmi = '2026-12-02T10:00:00-03:00';
    const chave = chaveAcesso('SC', dhEmi, cfg.cnpj, 1, 3, '33334444');
    const { nfe } = buildNfe({ id: orderId, ...pedido }, { name: 'Maria', cpf: '52998224725' }, cfg, {
      numero: 3,
      serie: 1,
      cNF: '33334444',
      dhEmi,
      homologacao: true,
      cMunDest: '3550308',
    });
    h.docs.set(`orders/${orderId}/nfeDocs/${chave}`, { environment: 'homologacao', nfe: JSON.stringify(nfe) });
    h.docs.set(`orders/${orderId}`, {
      ...pedido,
      status: 'cancelled',
      nfeTeste: {
        environment: 'homologacao',
        status: 'autorizada',
        attempt: 1,
        numero: 3,
        serie: 1,
        chave,
        dhEmi,
        cMunDest: '3550308',
        requestedAt: 'x',
        updatedAt: 'x',
      },
      ...extra,
    });
  };
  const notaFeita = {
    nfeDevTeste: { r1: { environment: 'homologacao', status: 'autorizada', chave: '1'.repeat(44) } },
  };

  it('mesma peça registrada de novo em outra troca: não sai segunda nota', async () => {
    venda('o20', notaFeita);
    h.docs.set('returns/r1', { orderId: 'o20', status: 'concluida', type: 'troca', items: [items[0]] });
    h.docs.set('returns/r2', { orderId: 'o20', status: 'concluida', type: 'troca', items: [items[0]] });
    await expect(issueNfeDevolucao('o20', 'r2', 'homologacao')).rejects.toThrow(/passa do que foi vendido/);
    expect(h.sent).toHaveLength(0);
  });

  it('peça que não foi vendida (preço digitado) ou quantidade a mais: recusa', async () => {
    venda('o21');
    h.docs.set('returns/r3', {
      orderId: 'o21',
      status: 'concluida',
      type: 'troca',
      items: [{ sku: 'xx', productName: 'Inventada', quantity: 1, unitPrice: 999999 }],
    });
    await expect(issueNfeDevolucao('o21', 'r3', 'homologacao')).rejects.toThrow(/Inventada/);
    h.docs.set('returns/r4', {
      orderId: 'o21',
      status: 'concluida',
      type: 'troca',
      items: [{ ...items[1], quantity: 50 }],
    });
    await expect(issueNfeDevolucao('o21', 'r4', 'homologacao')).rejects.toThrow(/passa do que foi vendido/);
    expect(h.sent).toHaveLength(0);
  });

  it('a outra peça do pedido, ainda não devolvida, sai normalmente', async () => {
    venda('o22', notaFeita);
    h.docs.set('returns/r1', { orderId: 'o22', status: 'concluida', type: 'troca', items: [items[0]] });
    h.docs.set('returns/r5', { orderId: 'o22', status: 'concluida', type: 'troca', items: [items[1]] });
    h.authorize = [{ kind: 'autorizada', nProt: '342260000006000', xml: '<nfeProc/>' }];
    expect(await issueNfeDevolucao('o22', 'r5', 'homologacao')).toBe('autorizada');
  });

  it('pedido inteiro depois de devolução parcial com nota: recusa', async () => {
    venda('o23', notaFeita);
    h.docs.set('returns/r1', { orderId: 'o23', status: 'concluida', type: 'troca', items: [items[0]] });
    await expect(issueNfeDevolucao('o23', 'cancelamento', 'homologacao')).rejects.toThrow(
      /devolveria essas peças de novo/,
    );
    expect(h.sent).toHaveLength(0);
  });
});

describe('aviso de número parado', () => {
  const DIA = 86_400_000;
  const velho = new Date(Date.now() - 5 * DIA).toISOString();
  const novo = new Date(Date.now() - DIA).toISOString();
  const avisos = () =>
    [...h.docs.keys()]
      .filter(p => p.startsWith('notifications/seller/items/'))
      .map(p => h.docs.get(p)!.message as string);
  beforeEach(() => h.docs.clear());

  it('avisa da nota de venda e da de devolução rejeitadas há dias, uma vez só', async () => {
    h.docs.set('orders/ord_venda', { nfe: { status: 'erro', numero: 7, serie: 1, updatedAt: velho } });
    h.docs.set('orders/ord_troca', {
      nfeDevErro: true,
      nfeDev: {
        ret_a: { status: 'erro', numero: 9, serie: 1, updatedAt: velho },
        ret_b: { status: 'autorizada', numero: 10, serie: 1, updatedAt: velho },
      },
    });
    expect(await warnStaleNfeErrors()).toBe(2);
    expect(avisos()).toEqual(
      expect.arrayContaining([expect.stringMatching(/a nota nº 7/), expect.stringMatching(/nota de devolução nº 9/)]),
    );
    expect(h.docs.get('orders/ord_troca')).not.toHaveProperty('nfeDevErro');
    expect(await warnStaleNfeErrors()).toBe(0);
  });

  it('rejeitada há pouco: espera, e a marca fica para a próxima volta', async () => {
    h.docs.set('orders/ord_troca', {
      nfeDevErro: true,
      nfeDev: { ret_a: { status: 'erro', numero: 9, serie: 1, updatedAt: novo } },
    });
    expect(await warnStaleNfeErrors()).toBe(0);
    expect(h.docs.get('orders/ord_troca')).toHaveProperty('nfeDevErro', true);
  });
});

describe('emissão: certificado, dados faltando e hora da autorização', () => {
  it('certificado vencido: não reserva número nem chama a SEFAZ', async () => {
    h.certValidTo = '2026-01-01T00:00:00.000Z';
    h.docs.set('orders/o5', { ...pedido });
    await expect(issueNfe('o5', 'homologacao')).rejects.toThrow(/certificado digital venceu/);
    expect(order('o5').nfeTeste).toBeUndefined();
    expect(h.docs.get('secureConfig/nfeNumeracao')).toBeUndefined();
    expect(h.sent).toHaveLength(0);
  });

  it('faltam dados depois de uma nota cancelada: não volta a ser "erro" com o número já usado', async () => {
    h.docs.set('orders/o6', {
      ...pedido,
      address: { ...pedido.address, street: '' },
      nfeTeste: {
        environment: 'homologacao',
        status: 'cancelada',
        attempt: 1,
        numero: 4,
        serie: 1,
        chave: 'x',
        requestedAt: 'x',
        updatedAt: 'x',
      },
    });
    expect(await issueNfe('o6', 'homologacao')).toBe('pendente_dados');
    expect(order('o6').nfeTeste).toMatchObject({ status: 'pendente_dados' });
  });

  it('nota de produção tira o pedido da fila do cron; a de homologação não', async () => {
    h.docs.set('orders/o8', { ...pedido, nfePendente: true });
    h.docs.set('orders/o9', { ...pedido, nfePendente: true, address: { ...pedido.address, street: '' } });
    h.docs.set('orders/o10', { ...pedido, nfePendente: true });
    h.authorize = [
      { kind: 'autorizada', nProt: '342260000005000', xml: '<nfeProc/>' },
      { kind: 'autorizada', nProt: '342260000005001', xml: '<nfeProc/>' },
    ];
    expect(await issueNfe('o8', 'producao')).toBe('autorizada');
    expect(await issueNfe('o9', 'producao')).toBe('pendente_dados');
    expect(await issueNfe('o10', 'homologacao')).toBe('autorizada');
    expect(h.docs.get('orders/o8')!.nfePendente).toBeUndefined();
    expect(h.docs.get('orders/o9')!.nfePendente).toBeUndefined();
    expect(h.docs.get('orders/o10')!.nfePendente).toBe(true);
  });

  it('as 24h do cancelamento contam da autorização na SEFAZ (dhRecbto)', async () => {
    h.docs.set('orders/o7', { ...pedido });
    h.authorize = [
      { kind: 'autorizada', nProt: '342260000004000', dhRecbto: '2026-12-01T10:00:05-03:00', xml: '<nfeProc/>' },
    ];
    expect(await issueNfe('o7', 'homologacao')).toBe('autorizada');
    expect(order('o7').nfeTeste.authorizedAt).toBe('2026-12-01T13:00:05.000Z');
  });
});

describe('nota de devolução da troca do pedido inteiro', () => {
  it('leva o frete da venda no valor, sem virar desconto', async () => {
    const cfg = nfeConfigFrom(store);
    const dhEmi = '2026-12-02T10:00:00-03:00';
    const chave = chaveAcesso('SC', dhEmi, cfg.cnpj, 1, 3, '33334444');
    const venda = { ...pedido, discountCents: 1000, totalCents: 42813 };
    const { nfe } = buildNfe({ id: 'o8', ...venda }, { name: 'Maria', cpf: '52998224725' }, cfg, {
      numero: 3,
      serie: 1,
      cNF: '33334444',
      dhEmi,
      homologacao: true,
      cMunDest: '3550308',
    });
    h.docs.set(`orders/o8/nfeDocs/${chave}`, { environment: 'homologacao', nfe: JSON.stringify(nfe) });
    h.docs.set('orders/o8', {
      ...venda,
      status: 'delivered',
      nfeTeste: {
        environment: 'homologacao',
        status: 'autorizada',
        attempt: 1,
        numero: 3,
        serie: 1,
        chave,
        dhEmi,
        cMunDest: '3550308',
        requestedAt: 'x',
        updatedAt: 'x',
      },
    });
    h.docs.set('returns/r8', { orderId: 'o8', status: 'concluida', type: 'troca', items });
    h.authorize = [{ kind: 'autorizada', nProt: '342260000005000', xml: '<nfeProc/>' }];
    expect(await issueNfeDevolucao('o8', 'r8', 'homologacao')).toBe('autorizada');
    const tot = (h.sent.at(-1) as { NFe: { infNFe: Record<string, any> } }).NFe.infNFe.total.ICMSTot;
    expect(tot).toMatchObject({ vProd: '413.13', vFrete: '25.00', vDesc: '10.00', vNF: '428.13' });
  });
});

describe('falha passageira da SEFAZ: nova tentativa automática', () => {
  const MIN = 60_000;
  const avisos = () => [...h.docs.keys()].filter(p => p.startsWith('notifications/seller/items/'));
  const paralisado = {
    kind: 'rejeitada',
    cStat: '108',
    motivo: 'Rejeição: Serviço Paralisado Momentaneamente',
    passageira: true,
  };
  const nfe = (id: string) => h.docs.get(`orders/${id}`)!.nfe as Data;
  const envelhece = (id: string, min: number) => {
    nfe(id).updatedAt = new Date(Date.now() - min * MIN).toISOString();
  };

  it('fica na fila sem aviso; a nova tentativa consulta a chave e reenvia a mesma nota', async () => {
    h.docs.set('orders/p1', { ...pedido, nfePendente: true });
    h.authorize = [paralisado];
    expect(await issueNfe('p1', 'producao')).toBe('erro');
    const rec = { ...nfe('p1') };
    expect(rec).toMatchObject({ status: 'erro', passageira: true, retentativas: 0 });
    expect(h.docs.get('orders/p1')!.nfePendente).toBe(true);
    expect(avisos()).toHaveLength(0);

    // Ainda na espera: nada acontece.
    expect(await retryNfePassageira('p1', 'producao')).toBe('erro');
    expect(h.consult).toEqual([]);

    envelhece('p1', 11);
    h.consultRes = [{ kind: 'inexistente' }];
    h.authorize = [{ kind: 'autorizada', nProt: '342260000009000', xml: '<nfeProc/>' }];
    expect(await retryNfePassageira('p1', 'producao')).toBe('autorizada');
    expect(h.consult).toEqual([rec.chave]);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]).toEqual(h.sent[0]);
    expect(nfe('p1')).toMatchObject({ status: 'autorizada', chave: rec.chave, numero: rec.numero, retentativas: 1 });
  });

  it('a nota já consta autorizada na SEFAZ: adota sem reenviar', async () => {
    h.docs.set('orders/p2', { ...pedido });
    h.authorize = [paralisado];
    await issueNfe('p2', 'producao');
    envelhece('p2', 11);
    expect(await retryNfePassageira('p2', 'producao')).toBe('autorizada');
    expect(h.sent).toHaveLength(1);
    expect(nfe('p2')).toMatchObject({ status: 'autorizada', nProt: '342260000000999' });
  });

  it('no teto: para, avisa a equipe e tira da fila', async () => {
    h.docs.set('orders/p3', { ...pedido });
    h.authorize = [paralisado];
    await issueNfe('p3', 'producao');
    for (let i = 1; i <= 5; i++) {
      envelhece('p3', 200);
      h.consultRes = [{ kind: 'erro', motivo: 'timeout' }];
      expect(await retryNfePassageira('p3', 'producao')).toBe('erro');
      expect(nfe('p3').retentativas).toBe(i);
    }
    expect(nfe('p3').passageira).toBeUndefined();
    expect(h.docs.get('orders/p3')!.nfePendente).toBeUndefined();
    expect(avisos()).toHaveLength(1);
    envelhece('p3', 1000);
    expect(await retryNfePassageira('p3', 'producao')).toBe('erro');
    expect(h.consult).toHaveLength(5);
  });

  it('rejeição de verdade não volta sozinha e avisa na hora', async () => {
    h.docs.set('orders/p4', { ...pedido, nfePendente: true });
    h.authorize = [{ kind: 'rejeitada', cStat: '225', motivo: 'Rejeição: Falha no Schema XML' }];
    expect(await issueNfe('p4', 'producao')).toBe('erro');
    expect(nfe('p4').passageira).toBeUndefined();
    expect(h.docs.get('orders/p4')!.nfePendente).toBeUndefined();
    expect(avisos()).toHaveLength(1);
    envelhece('p4', 1000);
    expect(await retryNfePassageira('p4', 'producao')).toBe('erro');
    expect(h.consult).toEqual([]);
  });
});

describe('consulta do município pelo CEP fora do ar', () => {
  const MIN = 60_000;
  const avisos = () => [...h.docs.keys()].filter(p => p.startsWith('notifications/seller/items/'));
  const fora = { falha: 'indisponivel' };
  const nfe = (id: string) => h.docs.get(`orders/${id}`)!.nfe as Data;
  const envelhece = (id: string, min: number) => {
    nfe(id).updatedAt = new Date(Date.now() - min * MIN).toISOString();
  };

  it('fica na fila sem aviso e sem número; o cron emite depois da espera', async () => {
    h.docs.set('orders/m1', { ...pedido, nfePendente: true });
    h.municipio = [fora];
    expect(await issueNfe('m1', 'producao')).toBe('pendente_dados');
    expect(nfe('m1')).toMatchObject({ status: 'pendente_dados', passageira: true, retentativas: 0 });
    expect(nfe('m1').numero).toBeUndefined();
    expect(h.docs.get('orders/m1')!.nfePendente).toBe(true);
    expect(avisos()).toHaveLength(0);
    expect(h.docs.get('secureConfig/nfeNumeracao')).toBeUndefined();

    // Ainda na espera: nada.
    expect(await retryNfePassageira('m1', 'producao')).toBe('pendente_dados');
    expect(h.sent).toHaveLength(0);

    envelhece('m1', 11);
    h.authorize = [{ kind: 'autorizada', nProt: '342260000009100', xml: '<nfeProc/>' }];
    expect(await retryNfePassageira('m1', 'producao')).toBe('autorizada');
    expect(nfe('m1')).toMatchObject({ status: 'autorizada', cMunDest: '3550308' });
    expect(nfe('m1').passageira).toBeUndefined();
    expect(h.docs.get('orders/m1')!.nfePendente).toBeUndefined();
  });

  it('no teto: para, tira da fila e avisa a equipe', async () => {
    h.docs.set('orders/m2', { ...pedido, nfePendente: true });
    h.municipio = [fora];
    await issueNfe('m2', 'producao');
    for (let i = 1; i < 5; i++) {
      envelhece('m2', 1000);
      h.municipio = [fora];
      expect(await retryNfePassageira('m2', 'producao')).toBe('pendente_dados');
      expect(nfe('m2')).toMatchObject({ passageira: true, retentativas: i });
      expect(h.docs.get('orders/m2')!.nfePendente).toBe(true);
    }
    expect(avisos()).toHaveLength(0);
    envelhece('m2', 1000);
    h.municipio = [fora];
    expect(await retryNfePassageira('m2', 'producao')).toBe('pendente_dados');
    expect(nfe('m2')).toMatchObject({ status: 'pendente_dados', retentativas: 5 });
    expect(nfe('m2').passageira).toBeUndefined();
    expect(h.docs.get('orders/m2')!.nfePendente).toBeUndefined();
    expect(avisos()).toHaveLength(1);
    // Parada de vez: o cron não tenta mais.
    envelhece('m2', 9999);
    expect(await retryNfePassageira('m2', 'producao')).toBe('pendente_dados');
    expect(h.municipio).toEqual([]);
  });

  it('CEP inexistente: faltam dados, sai da fila e avisa na hora', async () => {
    h.docs.set('orders/m3', { ...pedido, nfePendente: true });
    h.municipio = [{ falha: 'invalido' }];
    expect(await issueNfe('m3', 'producao')).toBe('pendente_dados');
    expect(nfe('m3').passageira).toBeUndefined();
    expect(String(nfe('m3').mensagem)).toMatch(/^Faltam dados: o CEP do cliente não foi encontrado/);
    expect(h.docs.get('orders/m3')!.nfePendente).toBeUndefined();
    expect(avisos()).toHaveLength(1);
  });

  it('CEP corrigido depois de uma falha passageira: a definitiva zera as tentativas', async () => {
    h.docs.set('orders/m4', { ...pedido, nfePendente: true });
    h.municipio = [fora, { falha: 'invalido' }];
    await issueNfe('m4', 'producao');
    envelhece('m4', 11);
    expect(await retryNfePassageira('m4', 'producao')).toBe('pendente_dados');
    expect(nfe('m4').passageira).toBeUndefined();
    expect(nfe('m4').retentativas).toBeUndefined();
    expect(h.docs.get('orders/m4')!.nfePendente).toBeUndefined();
    expect(avisos()).toHaveLength(1);
  });
});
