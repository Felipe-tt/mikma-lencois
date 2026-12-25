import axios from 'axios';
import forge from 'node-forge';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

import { readCertificate } from './certificate';
import { nfeConfigFrom } from './config';
import { buildNfe, ibsCbsFromInvoice } from './payload';
import { buildReturnNfe } from './returnPayload';
import { authorize, consult, cancel, danfePdf } from './sefaz';

/**
 * Integração com a nfewizard-io de verdade (geração do XML, assinatura com
 * certificado A1, envelope SOAP, leitura da resposta), com a SEFAZ simulada:
 * as chamadas HTTP são interceptadas no axios que a biblioteca usa.
 */

function selfSignedPfx(cnpj: string, password: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  const attrs = [
    { name: 'commonName', value: `MIKMA TESTE LTDA:${cnpj}` },
    { name: 'countryName', value: 'BR' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

const CNPJ = '29966649000143';
const cert: { pfx: Buffer; password: string } = { pfx: Buffer.alloc(0), password: 'senha-teste' };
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
  nfeRazaoSocial: 'MIKMA COMERCIO LTDA',
  nfeIe: '255520060',
  nfeCnpj: CNPJ,
});
const order = {
  id: 'ord_teste12345678',
  items: [
    { sku: 'p1_queen', productName: 'Jogo de cama Queen', quantity: 2, unitPrice: 18990 },
    { sku: 'p2_v1', productName: 'Fronha', quantity: 1, unitPrice: 3333 },
  ],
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
const customer = { name: 'Maria da Silva', cpf: '52998224725', email: 'maria@ex.com', phone: '47999990000' };

type Reply = (body: string, url: string) => string | Error;
let reply: Reply = () => '';
const requests: Array<{ url: string; body: string }> = [];
const originalCreate = axios.create;

const soap = (inner: string) =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>${inner}</soap:Body></soap:Envelope>`;
const accessKeyOf = (body: string) =>
  body.match(/Id="NFe(\d{44})"/)?.[1] ?? body.match(/<chNFe>(\d{44})<\/chNFe>/)?.[1] ?? '';
const authorized = (body: string) =>
  soap(
    `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4"><retEnviNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><verAplic>SVRS2026</verAplic><cStat>104</cStat><xMotivo>Lote processado</xMotivo><cUF>42</cUF><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SVRS2026</verAplic><chNFe>${accessKeyOf(body)}</chNFe><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><nProt>342260000012345</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retEnviNFe></nfeResultMsg>`,
  );
const rejected = (cStat: string, reason: string) => (body: string) =>
  soap(
    `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4"><retEnviNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><verAplic>SVRS2026</verAplic><cStat>104</cStat><xMotivo>Lote processado</xMotivo><cUF>42</cUF><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SVRS2026</verAplic><chNFe>${accessKeyOf(body)}</chNFe><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><cStat>${cStat}</cStat><xMotivo>${reason}</xMotivo></infProt></protNFe></retEnviNFe></nfeResultMsg>`,
  );

beforeAll(() => {
  cert.pfx = selfSignedPfx(CNPJ, cert.password);
  (axios as unknown as { create: unknown }).create = () => ({
    post: async (url: string, body: string) => {
      requests.push({ url, body });
      const r = reply(body, url);
      if (r instanceof Error) throw r;
      return { data: r, status: 200 };
    },
    get: async () => ({ data: '' }),
    interceptors: { request: { use: () => 0 }, response: { use: () => 0 } },
    defaults: { headers: {} },
  });
}, 60_000);
afterAll(() => {
  (axios as unknown as { create: unknown }).create = originalCreate;
});

describe('nfewizard-io com SEFAZ simulada', () => {
  it('nunca escreve senha, certificado ou CPF no log do servidor', async () => {
    const out: string[] = [];
    const orig = {
      log: console.log,
      error: console.error,
      warn: console.warn,
      info: console.info,
      table: console.table,
      out: process.stdout.write,
      err: process.stderr.write,
    };
    const grab = (...a: unknown[]) => {
      out.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    };
    Object.assign(console, { log: grab, error: grab, warn: grab, info: grab, table: grab });
    process.stdout.write = ((c: unknown) => {
      out.push(String(c));
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((c: unknown) => {
      out.push(String(c));
      return true;
    }) as typeof process.stderr.write;
    try {
      const { nfe, chave } = buildNfe(order, customer, config, {
        numero: 30,
        serie: 1,
        cNF: '31415926',
        dhEmi: '2026-10-27T12:00:00-03:00',
        homologacao: false,
        cMunDest: '3550308',
      });
      reply = authorized;
      expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('autorizada');
      reply = () => Object.assign(new Error('Request failed with status code 403'), { isAxiosError: true });
      await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
    } finally {
      Object.assign(console, { log: orig.log, error: orig.error, warn: orig.warn, info: orig.info, table: orig.table });
      process.stdout.write = orig.out;
      process.stderr.write = orig.err;
    }
    const all = out.join('\n');
    expect(all).not.toContain(cert.password);
    expect(all).not.toContain('senhaCertificado');
    expect(all).not.toContain(customer.cpf);
    expect(all).not.toContain('pathCertificado');
  }, 60_000);

  it('lê o certificado: titular, CNPJ e validade', () => {
    const info = readCertificate(cert.pfx, cert.password);
    expect(info.cnpj).toBe(CNPJ);
    expect(info.titular).toBe('MIKMA TESTE LTDA');
    expect(() => readCertificate(cert.pfx, 'errada')).toThrow(/senha/);
  });

  it('autoriza: XML assinado, chave certa, endpoint de homologação da SVRS e nfeProc salvo', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 7,
      serie: 1,
      cNF: '87654321',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    reply = authorized;
    const res = await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
    if (res.kind !== 'autorizada') console.log('MOTIVO', JSON.stringify(res));
    const req = requests.at(-1)!;
    expect(req.url).toMatch(/hom/i);
    expect(req.body).toContain(`Id="NFe${chave}"`);
    expect(req.body).toContain('<Signature');
    expect(req.body).toContain('<CPF>52998224725</CPF>');
    expect(req.body).toContain('<vNF>438.13</vNF>');
    expect(req.body).toContain('<tPag>17</tPag>');
    expect(res.kind).toBe('autorizada');
    if (res.kind === 'autorizada') {
      expect(res.nProt).toBe('342260000012345');
      expect(res.xml ?? '').toContain('<nfeProc');
      expect(res.xml ?? '').toContain('<protNFe');
    }
  }, 60_000);

  it('rejeição vira "rejeitada" com o motivo; denegação e duplicidade classificadas', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 8,
      serie: 1,
      cNF: '11223344',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    reply = rejected('225', 'Rejeição: Falha no Schema XML da NFe');
    const r1 = await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
    expect(r1.kind).toBe('rejeitada');
    reply = rejected('301', 'Uso Denegado: Irregularidade fiscal do emitente');
    expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('denegada');
    reply = rejected('204', 'Rejeição: Duplicidade de NF-e');
    expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('duplicada');
  }, 60_000);

  it('erro HTTP do webservice (403/500) também vira "incerta", nunca rejeição', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 11,
      serie: 1,
      cNF: '13572468',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    for (const status of [403, 500, 503]) {
      reply = () =>
        Object.assign(new Error(`Request failed with status code ${status}`), {
          isAxiosError: true,
          response: { status },
        });
      expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('incerta');
    }
  }, 60_000);

  it('sem resposta (rede) vira "incerta": nunca é tratada como rejeição', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 9,
      serie: 1,
      cNF: '55667788',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    reply = () => Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED', isAxiosError: true });
    expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('incerta');
  }, 60_000);

  it('consulta: autorizada, inexistente e cancelada', async () => {
    const accessKey = '42261029966649000143550010000000071876543210';
    reply = () =>
      soap(
        `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4"><retConsSitNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo><cUF>42</cUF><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><chNFe>${accessKey}</chNFe><protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><chNFe>${accessKey}</chNFe><dhRecbto>2026-10-27T12:00:05-03:00</dhRecbto><nProt>342260000099999</nProt><digVal>x=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retConsSitNFe></nfeResultMsg>`,
      );
    const c1 = await consult('homologacao', cert, 'SC', CNPJ, accessKey);
    expect(c1.kind).toBe('autorizada');
    if (c1.kind === 'autorizada') expect(c1.nProt).toBe('342260000099999');
    reply = () =>
      soap(
        `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4"><retConsSitNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cStat>217</cStat><xMotivo>Rejeicao: NF-e nao consta na base de dados da SEFAZ</xMotivo><cUF>42</cUF><chNFe>${accessKey}</chNFe></retConsSitNFe></nfeResultMsg>`,
      );
    expect((await consult('homologacao', cert, 'SC', CNPJ, accessKey)).kind).toBe('inexistente');
    reply = () =>
      soap(
        `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4"><retConsSitNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cStat>101</cStat><xMotivo>Cancelamento de NF-e homologado</xMotivo><cUF>42</cUF><chNFe>${accessKey}</chNFe></retConsSitNFe></nfeResultMsg>`,
      );
    expect((await consult('homologacao', cert, 'SC', CNPJ, accessKey)).kind).toBe('cancelada');
  }, 60_000);

  it('cancelamento: evento 110111 assinado', async () => {
    const accessKey = '42261029966649000143550010000000071876543210';
    reply = body =>
      soap(
        `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><retEnvEvento versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfe"><idLote>1</idLote><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cOrgao>42</cOrgao><cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo><retEvento versao="1.00"><infEvento><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cOrgao>42</cOrgao><cStat>135</cStat><xMotivo>Evento registrado e vinculado a NF-e</xMotivo><chNFe>${accessKeyOf(body)}</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><dhRegEvento>2026-10-27T13:00:00-03:00</dhRegEvento><nProt>342260000088888</nProt></infEvento></retEvento></retEnvEvento></nfeResultMsg>`,
      );
    const r = await cancel('homologacao', cert, 'SC', CNPJ, {
      chave: accessKey,
      nProt: '342260000099999',
      justificativa: 'Venda cancelada a pedido do cliente',
      dhEvento: '2026-10-27T13:00:00-03:00',
      ufCode: 42,
    });
    const req = requests.at(-1)!;
    expect(req.body).toContain('<tpEvento>110111</tpEvento>');
    expect(req.body).toContain('<Signature');
    expect(r.ok).toBe(true);
  }, 60_000);

  it('cancelamento: evento recusado sem "Rejeição" no texto não conta como cancelado; 155 conta', async () => {
    const accessKey = '42261029966649000143550010000000071876543210';
    const eventResponse = (cStat: string, reason: string) => (body: string) =>
      soap(
        `<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><retEnvEvento versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfe"><idLote>1</idLote><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cOrgao>42</cOrgao><cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo><retEvento versao="1.00"><infEvento><tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cOrgao>42</cOrgao><cStat>${cStat}</cStat><xMotivo>${reason}</xMotivo><chNFe>${accessKeyOf(body)}</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento></infEvento></retEvento></retEnvEvento></nfeResultMsg>`,
      );
    const args = {
      chave: accessKey,
      nProt: '342260000099999',
      justificativa: 'Venda cancelada a pedido do cliente',
      dhEvento: '2026-10-27T13:00:00-03:00',
      ufCode: 42,
    };
    reply = eventResponse('501', 'Prazo de cancelamento superior ao previsto na legislacao');
    expect(await cancel('homologacao', cert, 'SC', CNPJ, args)).toEqual({
      ok: false,
      motivo: '501 Prazo de cancelamento superior ao previsto na legislacao',
    });
    reply = eventResponse('155', 'Cancelamento homologado fora de prazo');
    expect((await cancel('homologacao', cert, 'SC', CNPJ, args)).ok).toBe(true);
  }, 60_000);

  it('gera a DANFE em PDF a partir do XML autorizado', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 10,
      serie: 1,
      cNF: '99887766',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    reply = authorized;
    const res = await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
    expect(res.kind).toBe('autorizada');
    const pdf = await danfePdf((res as { xml: string }).xml, chave);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(5000);
  }, 60_000);

  it('o XML enviado passa no schema oficial da SEFAZ (enviNFe 4.00); XML quebrado não passa', async () => {
    const cases = [
      order,
      {
        ...order,
        id: 'ord_card',
        items: [{ sku: 'p1_v1', productName: 'Lençol', quantity: 1, unitPrice: 15000, note: 'Fronha trocada: Floral' }],
        productsCents: 15000,
        shippingCents: 0,
        couponDiscountCents: 500,
        discountCents: 500,
        totalCents: 15400,
        address: {
          cep: '89010000',
          street: 'Rua XV',
          number: '1',
          complement: 'sala 2',
          neighborhood: 'Centro',
          city: 'Blumenau',
          state: 'SC',
        },
        payment: { method: 'card' },
        delivery: { carrier: 'pickup' },
      },
    ];
    const mod = (await import('nfewizard-io')) as unknown as {
      default: new () => {
        NFE_LoadEnvironment(a: unknown): Promise<void>;
        NFE_SchemaValidate(x: string, m: string): Promise<{ success: boolean }>;
      };
    };
    const w = new mod.default();
    await w.NFE_LoadEnvironment({
      config: {
        dfe: { pathCertificado: cert.pfx, senhaCertificado: cert.password, UF: 'SC', CPFCNPJ: CNPJ },
        nfe: { ambiente: 2, versaoDF: '4.00' },
        lib: {
          log: { exibirLogNoConsole: false, armazenarLogs: false },
          useOpenSSL: false,
          useForSchemaValidation: 'validateSchemaJsBased',
        },
      },
    });
    for (const [i, o] of cases.entries()) {
      const { nfe, chave } = buildNfe(o, customer, config, {
        numero: 20 + i,
        serie: 1,
        cNF: '24681357',
        dhEmi: '2026-10-27T12:00:00-03:00',
        homologacao: i === 0,
        cMunDest: o.address.state === 'SP' ? '3550308' : '4202404',
      });
      reply = authorized;
      await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
      const enviNFe = requests.at(-1)!.body.match(/<enviNFe[\s\S]*<\/enviNFe>/)?.[0] ?? '';
      expect((await w.NFE_SchemaValidate(enviNFe, 'NFeAutorizacao')).success).toBe(true);
      // Sem um campo obrigatório: o validador recusa (lança).
      await expect(
        w.NFE_SchemaValidate(enviNFe.replace(/<natOp>[^<]*<\/natOp>/, ''), 'NFeAutorizacao'),
      ).rejects.toThrow(/inesperado|esperado/i);
    }
  }, 120_000);

  it('nota da reforma (Simples, 2027) e devolução espelhada passam no schema e geram DANFE', async () => {
    const rtc = { ...config, rtcInicio: '2027-03-01', pIBSSN: 0.1, pCBSSN: 3.65 };
    const mod = (await import('nfewizard-io')) as unknown as {
      default: new () => {
        NFE_LoadEnvironment(a: unknown): Promise<void>;
        NFE_SchemaValidate(x: string, m: string): Promise<{ success: boolean }>;
      };
    };
    const w = new mod.default();
    await w.NFE_LoadEnvironment({
      config: {
        dfe: { pathCertificado: cert.pfx, senhaCertificado: cert.password, UF: 'SC', CPFCNPJ: CNPJ },
        nfe: { ambiente: 2, versaoDF: '4.00' },
        lib: {
          log: { exibirLogNoConsole: false, armazenarLogs: false },
          useOpenSSL: false,
          useForSchemaValidation: 'validateSchemaJsBased',
        },
      },
    });
    const ident = { serie: 1, cNF: '24681357', homologacao: true, cMunDest: '3550308' };
    const sale = buildNfe(order, customer, rtc, { ...ident, numero: 40, dhEmi: '2027-03-10T12:00:00-03:00' });
    const dev = buildReturnNfe(
      order,
      {
        items: [order.items[0]],
        valorCents: 37980,
        inteira: false,
        refChave: sale.chave,
        returnId: 'r1',
        espelho: ibsCbsFromInvoice(sale.nfe),
      },
      customer,
      rtc,
      { ...ident, numero: 41, dhEmi: '2027-04-02T12:00:00-03:00' },
    );
    const without = buildNfe(order, customer, rtc, { ...ident, numero: 42, dhEmi: '2027-01-15T12:00:00-03:00' });
    for (const { nfe, chave } of [sale, dev, without]) {
      reply = authorized;
      const res = await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
      expect(res.kind).toBe('autorizada');
      const body = requests.at(-1)!.body;
      const enviNFe = body.match(/<enviNFe[\s\S]*<\/enviNFe>/)?.[0] ?? '';
      expect((await w.NFE_SchemaValidate(enviNFe, 'NFeAutorizacao')).success).toBe(true);
      expect(body).toContain('<infRespTec>');
      expect(body).not.toContain('<PIS>');
      if (nfe !== without.nfe) {
        // Ordem do leiaute: cAtivSN depois de indTot; gTribSN no item e no total; vNFTot no fim.
        expect(body).toMatch(/<indTot>1<\/indTot><cAtivSN>01<\/cAtivSN>/);
        expect(body).toMatch(
          /<IBSCBS><CST>000<\/CST><cClassTrib>000001<\/cClassTrib><gTribSN><gIBSSN><pIBSSN>0\.1000<\/pIBSSN>/,
        );
        expect(body).toMatch(
          /<IBSCBSTot><vBCIBSCBS>0\.00<\/vBCIBSCBS><gTribSN><vIBSSN>[\d.]+<\/vIBSSN><vCBSSN>[\d.]+<\/vCBSSN><\/gTribSN><\/IBSCBSTot><vNFTot>[\d.]+<\/vNFTot><\/total>/,
        );
        const pdf = await danfePdf((res as { xml: string }).xml, chave);
        expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
      } else {
        expect(body).not.toContain('<IBSCBS>');
      }
    }
  }, 120_000);

  it('539 (número já usado por outra chave) não é confundida com duplicidade da mesma nota', async () => {
    const { nfe, chave } = buildNfe(order, customer, config, {
      numero: 12,
      serie: 1,
      cNF: '10203040',
      dhEmi: '2026-10-27T12:00:00-03:00',
      homologacao: true,
      cMunDest: '3550308',
    });
    const otherKey = '42261029966649000143550010000000121999999990';
    for (const reason of [
      `Rejeição: Duplicidade de NF-e, com diferença na Chave de Acesso [chNFe: ${otherKey}][nRec:421000012345678]`,
      `Rejeicao: Duplicidade de NF-e com diferenca na Chave de Acesso [chNFe:${otherKey}]`,
    ]) {
      reply = rejected('539', reason);
      const r = await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave);
      expect(r).toMatchObject({ kind: 'numero_usado', chaveExistente: otherKey });
    }
    reply = rejected('204', 'Rejeição: Duplicidade de NF-e [nRec:421000012345678]');
    expect((await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).kind).toBe('duplicada');
    // Número solto no texto não vira código de denegação.
    reply = rejected('225', 'Rejeição: Falha no Schema XML do lote de NFe [item 301]');
    expect(await authorize('homologacao', cert, 'SC', CNPJ, nfe, chave)).toMatchObject({
      kind: 'rejeitada',
      cStat: '?',
    });
  }, 60_000);
});
