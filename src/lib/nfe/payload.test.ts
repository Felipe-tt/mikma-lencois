import * as fc from 'fast-check';
import { describe, it, expect } from 'vitest';

import { nfeConfigFrom, type NfeConfig } from './config';
import {
  apportion,
  brasiliaIso,
  buildNfe,
  buildAccessKey,
  accessKeyCheckDigit,
  productCode,
  itemDescription,
  NfeDataError,
  HOMOLOGATION_RECIPIENT_NAME,
  randomCNF,
  type NfeOrder,
  type NfeIdentity,
} from './payload';
import { ibsCbsFromInvoice, nfeProblems, pctOf, isSimplesRtc } from './payload';
import { buildReturnNfe, soldAmount } from './returnPayload';

const cents = (s: unknown) => Math.round(Number(s ?? 0) * 100);
const customer = { name: 'Maria da Silva', cpf: '529.982.247-25', email: 'maria@ex.com', phone: '(47) 99999-0000' };
const address = {
  cep: '89010-000',
  street: 'Rua XV de Novembro',
  number: '100',
  neighborhood: 'Centro',
  city: 'Blumenau',
  state: 'SC',
};
const config = nfeConfigFrom({
  storeName: 'Mikma Lençóis',
  storeState: 'SC',
  storeCity: 'Blumenau',
  storeAddress: 'Rua das Flores',
  storeNumber: '10',
  storeNeighborhood: 'Centro',
  storeCep: '89010-100',
  storePhone: '(47) 3333-4444',
  storeEmail: 'contato@mikma.com.br',
  nfeRazaoSocial: 'MIKMA COMERCIO DE ROUPAS DE CAMA LTDA',
  nfeIe: '123.456.789',
});
const base: NfeOrder = {
  id: 'ord_abc123def456',
  items: [
    { sku: 'p1_queen', productName: 'Jogo de cama Queen', quantity: 2, unitPrice: 18990 },
    { sku: 'p2_v1', productName: 'Fronha', quantity: 1, unitPrice: 3333 },
  ],
  productsCents: 41313,
  shippingCents: 2500,
  totalCents: 43813,
  address,
  payment: { method: 'pix' },
  delivery: { carrier: 'correios_pac' },
};
const ident: NfeIdentity = {
  numero: 123,
  serie: 1,
  cNF: '12345678',
  dhEmi: '2026-10-27T12:00:00-03:00',
  homologacao: false,
  cMunDest: '4202404',
};

interface Det {
  prod: Record<string, string | number>;
  imposto: Record<string, unknown>;
}
function inf(order: NfeOrder, id: Partial<NfeIdentity> = {}) {
  const { nfe, chave } = buildNfe(order, customer, config, { ...ident, ...id });
  return { chave, inf: (nfe.NFe as { infNFe: Record<string, unknown> }).infNFe as Record<string, any> };
}
function itemSum(det: Det[], k: string) {
  return det.reduce((a, d) => a + cents(d.prod[k]), 0);
}

describe('apportion', () => {
  it('reparte sem perder centavo e na proporção', () => {
    expect(apportion(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(apportion(1, [3, 1])).toEqual([1, 0]);
    expect(apportion(500, [0, 100])).toEqual([0, 500]);
    expect(apportion(0, [5, 5])).toEqual([0, 0]);
    for (const [t, w] of [
      [999, [7, 13, 1]],
      [4381, [37980, 3333]],
      [1, [1, 1, 1]],
    ] as const) {
      expect(apportion(t, [...w]).reduce((a, b) => a + b, 0)).toBe(t);
    }
  });
});

describe('chave de acesso', () => {
  // Mesmo cálculo da nfewizard-io (pesos 4,3,2,9..2 da esquerda).
  const libDv = (seq: string) => {
    const weights = [
      4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2, 9, 8, 7,
      6, 5, 4, 3, 2,
    ];
    const r = seq.split('').reduce((a, c, i) => a + Number(c) * weights[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  it('dígito verificador igual ao da biblioteca e chave com 44 dígitos', () => {
    for (let i = 0; i < 50; i++) {
      const seq = Array.from({ length: 43 }, () => Math.floor(Math.random() * 10)).join('');
      expect(accessKeyCheckDigit(seq)).toBe(libDv(seq));
    }
    const accessKey = buildAccessKey('SC', '2026-10-27T12:00:00-03:00', '29966649000143', 1, 123, '12345678');
    expect(accessKey).toMatch(/^42261029966649000143550010000001231123456780?\d$/);
    expect(accessKey).toHaveLength(44);
  });
  it('código numérico nunca igual ao número da nota', () => {
    for (let i = 0; i < 20; i++) expect(Number(randomCNF(5))).not.toBe(5);
  });
});

describe('buildNfe', () => {
  it('pedido PIX em SC: CFOP interno, frete rateado e total exato', () => {
    const { inf: n, chave } = inf(base);
    const det = n.det as Det[];
    expect(n.Id).toBe(chave);
    expect(itemSum(det, 'vProd')).toBe(41313);
    expect(itemSum(det, 'vFrete')).toBe(2500);
    expect(itemSum(det, 'vProd') - itemSum(det, 'vDesc') + itemSum(det, 'vFrete') + itemSum(det, 'vOutro')).toBe(
      cents(n.total.ICMSTot.vNF),
    );
    expect(cents(n.total.ICMSTot.vNF)).toBe(43813);
    expect(n.ide.idDest).toBe(1);
    expect(det.every(d => d.prod.CFOP === 5101)).toBe(true);
    expect(n.ide.indPres).toBe(2);
    expect(n.ide.indIntermed).toBe(0);
    expect(n.ide.tpAmb).toBe(1);
    expect(n.ide.cDV).toBe(Number(chave.slice(-1)));
    expect(n.dest.CNPJCPF).toBe('52998224725');
    expect(n.dest.xNome).toBe('Maria da Silva');
    expect(n.dest.indIEDest).toBe(9);
    expect(n.emit.IE).toBe('123456789');
    expect(n.emit.CRT).toBe(1);
    expect(n.pag.detPag.tPag).toBe('17');
    expect(det[0].imposto.ICMS).toEqual({ ICMSSN102: { orig: 0, CSOSN: 102 } });
    expect(det[0].imposto.PIS).toEqual({ PISOutr: { CST: '49', vBC: 0, pPIS: 0, vPIS: 0 } });
    expect(n.infRespTec.CNPJ).toBe('05338341000195');
  });

  it('desconto e acréscimo do cartão rateados, fora de SC', () => {
    const order: NfeOrder = {
      ...base,
      couponDiscountCents: 1000,
      discountCents: 1000,
      totalCents: 41313 - 1000 + 2500 + 1777,
      address: { ...address, state: 'sp', city: 'São Paulo' },
      payment: { method: 'card' },
    };
    const { inf: n } = inf(order, { cMunDest: '3550308' });
    const det = n.det as Det[];
    expect(itemSum(det, 'vDesc')).toBe(1000);
    expect(itemSum(det, 'vOutro')).toBe(1777);
    expect(cents(n.total.ICMSTot.vDesc)).toBe(1000);
    expect(cents(n.total.ICMSTot.vOutro)).toBe(1777);
    expect(n.ide.idDest).toBe(2);
    expect(n.dest.enderDest.UF).toBe('SP');
    expect(det.every(d => d.prod.CFOP === 6107)).toBe(true);
    expect(n.pag.detPag.tPag).toBe('03');
    for (const d of det) expect(cents(d.prod.vDesc)).toBeLessThanOrEqual(cents(d.prod.vProd));
  });

  it('homologação: ambiente 2 e o nome exigido pela SEFAZ', () => {
    const { inf: n } = inf(base, { homologacao: true });
    expect(n.ide.tpAmb).toBe(2);
    expect(n.dest.xNome).toBe(HOMOLOGATION_RECIPIENT_NAME);
  });

  it('retirada na loja: sem frete', () => {
    const { inf: n } = inf({ ...base, shippingCents: 0, totalCents: 41313, delivery: { carrier: 'pickup' } });
    expect(n.transp.modFrete).toBe(9);
    expect(n.total.ICMSTot.vFrete).toBe('0.00');
  });

  it('lista tudo o que falta em vez de mandar nota inválida', () => {
    try {
      buildNfe(
        { ...base, address: { ...address, cep: '123', state: 'XX' } },
        { ...customer, cpf: '111.111.111-11' },
        { ...config, ie: '' },
        { ...ident, cMunDest: '' },
      );
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(NfeDataError);
      const problems = (err as NfeDataError).problems.join(' | ');
      for (const p of [/CPF/, /CEP/, /UF do endereço/, /inscrição estadual/, /IBGE da cidade do cliente/]) {
        expect(problems).toMatch(p);
      }
    }
  });

  it('recusa totais incoerentes', () => {
    expect(() => buildNfe({ ...base, totalCents: 100 }, customer, config, ident)).toThrow(NfeDataError);
    expect(() => buildNfe({ ...base, productsCents: 1 }, customer, config, ident)).toThrow(NfeDataError);
  });

  it('limpa quebras de linha e limita tamanhos', () => {
    const { inf: n } = inf({
      ...base,
      items: [{ ...base.items[0], productName: 'Jogo\nde cama' + 'x'.repeat(300) }],
      productsCents: 37980,
      totalCents: 40480,
    });
    const x = (n.det as Det[])[0].prod.xProd as string;
    expect(x).not.toMatch(/\n/);
    expect(x.length).toBeLessThanOrEqual(120);
  });
});

describe('código, descrição e transporte', () => {
  it('código curto e estável por SKU', () => {
    const c = productCode('Q5SAYv9QjKQ9pX4MdNUQ_casal_malha');
    expect(c).toMatch(/^MK-[0-9A-Z]{7}$/);
    expect(productCode('Q5SAYv9QjKQ9pX4MdNUQ_casal_malha')).toBe(c);
    expect(productCode('Q5SAYv9QjKQ9pX4MdNUQ_queen_malha')).not.toBe(c);
  });
  it('descrição sem repetir o que o nome já diz', () => {
    const i = { sku: 'x', quantity: 1, unitPrice: 1 };
    expect(
      itemDescription({
        ...i,
        productName: 'Jogo Casal Padrão 3 Peças',
        variant: { size: 'casal', colorName: 'Mescla' },
      }),
    ).toBe('Jogo Casal Padrão 3 Peças Mescla');
    expect(
      itemDescription({ ...i, productName: 'Lençol Malha Branco', variant: { size: 'queen', colorName: 'Branco' } }),
    ).toBe('Lençol Malha Branco Queen');
    expect(itemDescription({ ...i, productName: 'Lençol Berco', variant: { size: 'berco' } })).toBe('Lençol Berco');
    expect(itemDescription({ ...i, productName: 'Fronha Floral', variant: { size: 'unico', colorName: 'Rosa' } })).toBe(
      'Fronha Floral Rosa',
    );
  });
  it('entrega leva o volume; Correios, a transportadora; retirada, sem frete', () => {
    const correios = inf({ ...base, delivery: { carrier: 'correios_pac' } }).inf.transp as Record<string, unknown>;
    expect(correios.modFrete).toBe(0);
    expect((correios.transporta as Record<string, unknown>).CNPJCPF).toBe('34028316000103');
    expect(correios.vol).toEqual([expect.objectContaining({ qVol: 1, esp: 'PACOTE' })]);
    const uber = inf({ ...base, delivery: { carrier: 'uber_direct' } }).inf.transp as Record<string, unknown>;
    expect(uber.transporta).toBeUndefined();
    expect(inf({ ...base, delivery: { carrier: 'pickup' } }).inf.transp).toEqual({ modFrete: 9 });
  });
});

describe('brasiliaIso / nfeConfigFrom', () => {
  it('converte para o horário de Brasília', () => {
    expect(brasiliaIso(new Date('2026-01-01T02:30:00Z'))).toBe('2025-12-31T23:30:00-03:00');
  });
  it('usa o padrão campo a campo e os dados da loja', () => {
    const c = nfeConfigFrom({
      nfeEnvironment: 'producao',
      nfeNcm: '6302.10.00',
      nfeCsosn: '',
      storeCnpj: '29.966.649/0001-43',
    });
    expect(c.environment).toBe('producao');
    expect(c.ncm).toBe('63021000');
    expect(c.csosn).toBe('102');
    expect(c.cnpj).toBe('29966649000143');
    expect(c.autoEmit).toBe(false);
    expect(c.codMunicipio).toBe('4202404');
  });
});

describe('nota de devolução', () => {
  const refKey = '42261005338341000195550010000001231123456781';
  const dev = (items: NfeOrder['items'], amountCents: number, full = false) => {
    const { nfe } = buildReturnNfe(
      base,
      { items, valorCents: amountCents, inteira: full, refChave: refKey, returnId: 'r1' },
      customer,
      config,
      ident,
    );
    return (nfe.NFe as { infNFe: Record<string, any> }).infNFe;
  };
  it('é de entrada, finalidade devolução, referencia a venda e não tem pagamento', () => {
    const n = dev([base.items[0]], 37980);
    expect(n.ide).toMatchObject({ tpNF: 0, finNFe: 4, natOp: 'Devolução de venda', NFref: { refNFe: refKey } });
    expect(n.pag.detPag).toMatchObject({ tPag: '90' });
    expect(n.infAdic.infCpl).toContain(refKey);
  });
  it('CFOP de devolução e CSOSN 900 por padrão', () => {
    const n = dev([base.items[0]], 37980);
    expect(n.det[0].prod.CFOP).toBe(1201);
    expect(n.det[0].imposto.ICMS).toEqual({ ICMSSN900: { orig: 0, CSOSN: 900 } });
  });
  it('parte do pedido: só as peças, sem frete, total = valor devolvido', () => {
    const n = dev([base.items[1]], 3000);
    expect(n.det).toHaveLength(1);
    expect(cents(n.total.ICMSTot.vFrete)).toBe(0);
    expect(cents(n.total.ICMSTot.vDesc)).toBe(333);
    expect(cents(n.total.ICMSTot.vNF)).toBe(3000);
  });
  it('pedido inteiro: frete junto', () => {
    const n = dev(base.items, 43813, true);
    expect(cents(n.total.ICMSTot.vFrete)).toBe(2500);
    expect(cents(n.total.ICMSTot.vNF)).toBe(43813);
  });
});

describe('reforma tributária: Simples Nacional sem regime regular (NT 2026.005)', () => {
  const rtc: NfeConfig = { ...config, rtcInicio: '2027-03-01', pIBSSN: 0.1, pCBSSN: 3.65 };
  const build = (c = rtc, dhEmi = '2027-03-10T10:00:00-03:00', order: NfeOrder = base) => {
    const { nfe } = buildNfe(order, customer, c, { ...ident, dhEmi });
    return (nfe.NFe as { infNFe: Record<string, any> }).infNFe;
  };
  const itemValue = (d: Det) => cents(d.prod.vProd) - cents(d.prod.vDesc) + cents(d.prod.vFrete) + cents(d.prod.vOutro);

  it('a partir da data: cAtivSN, IBS/CBS no gTribSN, totais iguais à soma e vNFTot', () => {
    const n = build();
    const det = n.det as Det[];
    for (const d of det) {
      expect(d.prod.cAtivSN).toBe('01');
      const g = d.imposto.IBSCBS as any;
      expect(g.CST).toBe('000');
      expect(g.cClassTrib).toBe('000001');
      expect(g.gIBSCBS).toBeUndefined();
      expect(g.gTribSN.gIBSSN.pIBSSN).toBe('0.1000');
      expect(g.gTribSN.gCBSSN.pCBSSN).toBe('3.6500');
      expect(cents(g.gTribSN.gIBSSN.vIBSSN)).toBe(Math.round((itemValue(d) * 1000) / 1e6));
      expect(cents(g.gTribSN.gCBSSN.vCBSSN)).toBe(Math.round((itemValue(d) * 36500) / 1e6));
      expect(cents((d as any).vItem)).toBe(itemValue(d));
    }
    const tot = n.total.IBSCBSTot;
    expect(tot.vBCIBSCBS).toBe('0.00');
    expect(cents(tot.gTribSN.vIBSSN)).toBe(
      det.reduce((s, d: any) => s + cents(d.imposto.IBSCBS.gTribSN.gIBSSN.vIBSSN), 0),
    );
    expect(cents(tot.gTribSN.vCBSSN)).toBe(
      det.reduce((s, d: any) => s + cents(d.imposto.IBSCBS.gTribSN.gCBSSN.vCBSSN), 0),
    );
    expect(n.total.vNFTot).toBe(n.total.ICMSTot.vNF);
    expect(det.reduce((s, d: any) => s + cents(d.vItem), 0)).toBe(cents(n.total.vNFTot));
    // Ordem do leiaute: vNFTot depois do IBSCBSTot; vItem depois de infAdProd.
    expect(Object.keys(n.total)).toEqual(['ICMSTot', 'IBSCBSTot', 'vNFTot']);
    // PIS e COFINS acabam em 2027.
    expect(det.every(d => !('PIS' in d.imposto) && !('COFINS' in d.imposto))).toBe(true);
    expect(n.emit.tpRegimeIBSCBS).toBeUndefined();
  });

  it('antes da data: nota de hoje, sem os campos novos e com PIS/COFINS', () => {
    const n = build(rtc, '2026-12-20T10:00:00-03:00');
    const det = n.det as Det[];
    expect(det.every(d => d.prod.cAtivSN === undefined && !('IBSCBS' in d.imposto) && !('vItem' in d))).toBe(true);
    expect(det.every(d => 'PIS' in d.imposto && 'COFINS' in d.imposto)).toBe(true);
    expect(Object.keys(n.total)).toEqual(['ICMSTot']);
  });

  it('2027 antes da data da reforma: sem PIS/COFINS e ainda sem IBS/CBS', () => {
    const n = build(rtc, '2027-02-27T10:00:00-03:00');
    const det = n.det as Det[];
    expect(det.every(d => !('PIS' in d.imposto) && !('IBSCBS' in d.imposto) && d.prod.cAtivSN === undefined)).toBe(
      true,
    );
    expect(isSimplesRtc(rtc, '2027-02-28T23:59:59-03:00')).toBe(false);
    expect(isSimplesRtc(rtc, '2027-03-01T00:00:00-03:00')).toBe(true);
  });

  it('sem as alíquotas a nota não sai; alíquota zero vale', () => {
    expect(() => build({ ...rtc, pIBSSN: null })).toThrow(/alíquotas efetivas/);
    expect(() => build({ ...rtc, pCBSSN: null })).toThrow(/alíquotas efetivas/);
    // Alíquota zero é informação válida.
    const n = build({ ...rtc, pIBSSN: 0 });
    expect((n.det as any[])[0].imposto.IBSCBS.gTribSN.gIBSSN).toEqual({ pIBSSN: '0.0000', vIBSSN: '0.00' });
  });

  it('MEI (CRT 4): sem cAtivSN e sem IBS/CBS', () => {
    const n = build({ ...rtc, crt: 4, pIBSSN: null, pCBSSN: null });
    expect((n.det as Det[]).every(d => d.prod.cAtivSN === undefined && !('IBSCBS' in d.imposto))).toBe(true);
    expect(n.emit.CRT).toBe(4);
  });

  it('regime normal ou sublimite (CRT 2 e 3) não sai: os grupos de ICMS são do Simples', () => {
    for (const crt of [2, 3]) expect(() => build({ ...rtc, crt })).toThrow(/CRT/);
  });

  it('responsável técnico sempre na nota, com contato@mikma.com.br e o telefone da loja; sem telefone, a nota não sai', () => {
    // O e-mail da loja pode ser outro: o do responsável técnico é fixo.
    expect(nfeConfigFrom({ storeEmail: 'vendas@outro.com.br' }).respTecEmail).toBe('contato@mikma.com.br');
    expect(build().infRespTec).toEqual({
      CNPJ: '05338341000195',
      xContato: 'MIKMA COMERCIO DE ROUPAS DE CAMA LTDA',
      email: 'contato@mikma.com.br',
      fone: '4733334444',
    });
    expect(nfeProblems(base, customer, { ...config, telefone: '3333' }, false).join()).toMatch(/telefone da loja/);
  });

  it('tributos aproximados (Lei 12.741) por item, no total e no texto', () => {
    const n = build({ ...rtc, tributosAprox: 9.5 }, '2026-12-20T10:00:00-03:00');
    const det = n.det as any[];
    const sum = det.reduce((s, d) => s + cents(d.imposto.vTotTrib), 0);
    expect(det.every(d => Object.keys(d.imposto)[0] === 'vTotTrib')).toBe(true);
    expect(cents(n.total.ICMSTot.vTotTrib)).toBe(sum);
    expect(sum).toBe(det.reduce((s, d) => s + pctOf(itemValue(d), 9.5), 0));
    expect(n.infAdic.infCpl).toMatch(/Valor aproximado dos tributos: R\$ \d+,\d{2} \(9,5%\), Lei 12\.741\/2012\./);
    expect(build().infAdic.infCpl).not.toMatch(/aproximado/);
  });

  it('pctOf arredonda ao centavo sem erro de ponto flutuante', () => {
    expect(pctOf(10000, 3.65)).toBe(365);
    expect(pctOf(4381, 0.1)).toBe(4);
    expect(pctOf(5, 10)).toBe(1); // 0,5 centavo arredonda para cima
    expect(pctOf(123456, 1.2345)).toBe(1524);
  });
});

describe('devolução espelha o IBS/CBS da nota da venda', () => {
  const refKey = '42270305338341000195550010000001231123456781';
  const rtc: NfeConfig = { ...config, rtcInicio: '2027-03-01', pIBSSN: 0.1, pCBSSN: 3.65 };
  const dhDev = '2027-05-02T10:00:00-03:00';
  const sale = (dhEmi: string) => buildNfe(base, customer, rtc, { ...ident, dhEmi }).nfe;

  it('usa CST, cClassTrib e alíquotas da venda, mesmo com a configuração mudada', () => {
    const mirror = ibsCbsFromInvoice(sale('2027-03-10T10:00:00-03:00'));
    expect(mirror.get(productCode('p1_queen'))).toEqual({
      CST: '000',
      cClassTrib: '000001',
      pIBSSN: 0.1,
      pCBSSN: 3.65,
    });
    const { nfe } = buildReturnNfe(
      base,
      { items: [base.items[0]], valorCents: 37980, inteira: false, refChave: refKey, returnId: 'r1', espelho: mirror },
      customer,
      { ...rtc, pIBSSN: 0.2, pCBSSN: 5, rtcClassTrib: '999999' },
      { ...ident, dhEmi: dhDev },
    );
    const n = (nfe.NFe as { infNFe: Record<string, any> }).infNFe;
    const g = n.det[0].imposto.IBSCBS;
    expect(g.cClassTrib).toBe('000001');
    expect(g.gTribSN.gCBSSN).toEqual({ pCBSSN: '3.6500', vCBSSN: (pctOf(37980, 3.65) / 100).toFixed(2) });
    expect(n.total.IBSCBSTot.gTribSN.vCBSSN).toBe(g.gTribSN.gCBSSN.vCBSSN);
    expect(n.det[0].prod.cAtivSN).toBe('01');
    expect(n.ide.finNFe).toBe(4);
    expect(n.total.ICMSTot.vTotTrib).toBeUndefined();
  });

  it('venda de antes da reforma: devolução sem IBS/CBS (e sem pedir alíquota)', () => {
    const mirror = ibsCbsFromInvoice(sale('2027-01-10T10:00:00-03:00'));
    expect(mirror.get(productCode('p1_queen'))).toBeNull();
    const { nfe } = buildReturnNfe(
      base,
      { items: [base.items[0]], valorCents: 37980, inteira: false, refChave: refKey, returnId: 'r1', espelho: mirror },
      customer,
      { ...rtc, pIBSSN: null, pCBSSN: null },
      { ...ident, dhEmi: dhDev },
    );
    const n = (nfe.NFe as { infNFe: Record<string, any> }).infNFe;
    expect('IBSCBS' in n.det[0].imposto).toBe(false);
    expect(n.total.IBSCBSTot).toBeUndefined();
    expect(n.total.vNFTot).toBeUndefined();
  });

  it('lê a nota salva como JSON (o que o serviço guarda antes do envio)', () => {
    const json = JSON.parse(JSON.stringify(sale('2027-03-10T10:00:00-03:00')));
    expect(ibsCbsFromInvoice(json).get(productCode('p2_v1'))?.pCBSSN).toBe(3.65);
    expect(ibsCbsFromInvoice(null).size).toBe(0);
  });
});

describe('valor das peças na nota de devolução da troca', () => {
  const sale: NfeOrder = {
    id: 'ord_troca',
    items: [
      { sku: 'A', productName: 'Lençol', quantity: 2, unitPrice: 10000 },
      { sku: 'B', productName: 'Fronha', quantity: 1, unitPrice: 5000 },
    ],
    productsCents: 25000,
    shippingCents: 2000,
    discountCents: 2500,
    totalCents: 24500,
  };

  it('usa o valor da venda com o desconto, sem o frete', () => {
    // Desconto de 10% rateado: A leva 2000, B 500.
    expect(soldAmount(sale, [{ sku: 'A', productName: 'Lençol', quantity: 1, unitPrice: 10000 }])).toBe(9000);
    expect(soldAmount(sale, [{ sku: 'B', productName: 'Fronha', quantity: 1, unitPrice: 5000 }])).toBe(4500);
  });

  it('acréscimo do cartão entra, como na nota da venda', () => {
    const card = { ...sale, totalCents: 25500 }; // 1000 de juros
    expect(soldAmount(card, [{ sku: 'B', productName: 'Fronha', quantity: 1, unitPrice: 5000 }])).toBe(4700);
  });

  it('peça que não está no pedido vai pelo preço', () => {
    expect(soldAmount(sale, [{ sku: 'Z', productName: 'Outra', quantity: 1, unitPrice: 3000 }])).toBe(3000);
  });
});

describe('somas da nota em qualquer pedido', () => {
  // Conferência barata dentro do laço: o expect custa ~3x a montagem da nota.
  // Se falhar, o fast-check reduz e mostra o pedido e a semente.
  const same = (o: string, a: unknown, b: unknown) => {
    if (a !== b) throw new Error(`${o}: ${String(a)} != ${String(b)}`);
  };
  // Pedido aleatório: itens, frete, desconto (PIX e cupom), acréscimo do
  // cartão e destino. A SEFAZ rejeita nota cujas somas não fecham (531 a 535,
  // 564, 610), e um centavo a mais ou a menos no rateio já basta.
  const order = fc.record({
    items: fc.array(
      fc.record({ quantity: fc.integer({ min: 1, max: 6 }), unitPrice: fc.integer({ min: 1, max: 150_000 }) }),
      { minLength: 1, maxLength: 8 },
    ),
    shipping: fc.integer({ min: 0, max: 9_000 }),
    discountPct: fc.double({ min: 0, max: 1, noNaN: true }),
    other: fc.integer({ min: 0, max: 5_000 }),
    state: fc.constantFrom('SC', 'SP', 'AM'),
    method: fc.constantFrom('pix', 'credit_card'),
  });

  it('itens somam os totais, vNF é o total do pedido e o pagamento fecha', () => {
    fc.assert(
      fc.property(order, p => {
        const items = p.items.map((it, i) => ({ sku: `p${i}_v1`, productName: `Lençol ${i}`, ...it }));
        const products = items.reduce((a, it) => a + it.quantity * it.unitPrice, 0);
        const discount = Math.floor(products * p.discountPct);
        const order: NfeOrder = {
          ...base,
          items,
          productsCents: products,
          shippingCents: p.shipping,
          discountCents: discount,
          totalCents: products - discount + p.shipping + p.other,
          address: { ...address, state: p.state },
          payment: { method: p.method },
        };
        const { inf: x } = inf(order);
        const det = x.det as Det[];
        const tot = x.total.ICMSTot;
        for (const k of ['vProd', 'vFrete', 'vDesc', 'vOutro'] as const) {
          same(`soma de ${k}`, itemSum(det, k), cents(tot[k]));
        }
        same('vNF', cents(tot.vNF), order.totalCents);
        same(
          'vNF pela fórmula',
          cents(tot.vProd) - cents(tot.vDesc) + cents(tot.vFrete) + cents(tot.vOutro),
          cents(tot.vNF),
        );
        same('vPag', cents(x.pag.detPag.vPag), order.totalCents);
        det.forEach((d, i) => {
          if (cents(d.prod.vDesc) > cents(d.prod.vProd)) throw new Error(`item ${i}: vDesc maior que vProd`);
          same(`item ${i}: vProd`, cents(d.prod.vProd), Number(d.prod.qCom) * cents(d.prod.vUnCom));
          for (const k of ['vFrete', 'vDesc', 'vOutro']) {
            if (cents(d.prod[k]) < 0) throw new Error(`item ${i}: ${k} negativo`);
          }
          same(`item ${i}: CFOP`, d.prod.CFOP, p.state === 'SC' ? 5101 : 6107);
        });
      }),
      { numRuns: 3000 },
    );
    // 3000 pedidos levam ~1 s numa máquina livre; com a suíte inteira e outros
    // processos disputando a CPU passam dos 5 s padrão do vitest.
  }, 60_000);
});
