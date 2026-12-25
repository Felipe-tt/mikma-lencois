import { isValidCpf, isValidCep, onlyDigits } from '@/lib/shared/masks';
import { TIME_ZONE } from '@/lib/utils/format';

import type { NfeConfig } from './config';

/**
 * Montagem da NF-e (modelo 55, leiaute 4.00) de um pedido, no formato de
 * objeto da biblioteca nfewizard-io (mesmos nomes das tags do XML). Funções
 * puras: validam, calculam e montam; quem envia é o sefaz.ts.
 *
 * Valores: o desconto (PIX + cupom), o frete e o acréscimo do parcelamento
 * no cartão são rateados entre os itens, ao centavo, de forma que a soma da
 * nota bata exatamente com o total cobrado do cliente.
 */

export class NfeDataError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Dados insuficientes para a nota: ${problems.join('; ')}`);
  }
}

export interface NfeOrderItem {
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number; // centavos
  note?: string;
  variant?: { size?: string; colorName?: string; color?: string };
}

export interface NfeOrder {
  id: string;
  items: NfeOrderItem[];
  productsCents?: number;
  shippingCents?: number;
  discountCents?: number;
  pixDiscountCents?: number;
  couponDiscountCents?: number;
  totalCents: number;
  address?: {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  };
  payment?: { method?: string };
  delivery?: { carrier?: string };
}

interface NfeCustomer {
  name: string;
  cpf: string;
  email?: string;
  phone?: string;
}

/** Dados da nota que precisam ser os mesmos em toda nova tentativa (a chave depende deles). */
export interface NfeIdentity {
  numero: number;
  serie: number;
  cNF: string; // código numérico aleatório de 8 dígitos
  dhEmi: string; // ISO com -03:00
  homologacao: boolean;
  cMunDest: string; // IBGE do município do cliente
}

// Exigência da SEFAZ: em homologação o nome do destinatário é este texto.
export const HOMOLOGATION_RECIPIENT_NAME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

export const UF_CODE: Record<string, number> = {
  RO: 11,
  AC: 12,
  AM: 13,
  RR: 14,
  PA: 15,
  AP: 16,
  TO: 17,
  MA: 21,
  PI: 22,
  CE: 23,
  RN: 24,
  PB: 25,
  PE: 26,
  AL: 27,
  SE: 28,
  BA: 29,
  MG: 31,
  ES: 32,
  RJ: 33,
  SP: 35,
  PR: 41,
  SC: 42,
  RS: 43,
  MS: 50,
  MT: 51,
  GO: 52,
  DF: 53,
};

const amount = (cents: number) => (cents / 100).toFixed(2);
const amountBr = (cents: number) => amount(cents).replace('.', ',');
const digits = (v: string | undefined) => onlyDigits(v ?? '');
// A SEFAZ recusa quebras de linha, caracteres de controle e espaços nas pontas.
const clean = (v: string | undefined, max: number) =>
  (v ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();

/**
 * Código do produto na nota: curto e estável por SKU ("MK-4F7Q2X"). O SKU
 * interno tem o id do banco ("Q5SAYv9QjKQ9pX4MdNUQ_casal_malha") e
 * quebrava em três linhas na coluna de código do DANFE.
 */
export function productCode(sku: string): string {
  let h = 0x811c9dc5;
  for (const ch of sku) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `MK-${h.toString(36).toUpperCase().padStart(7, '0').slice(-7)}`;
}

const SIZE_LABEL: Record<string, string> = {
  solteiro: 'Solteiro',
  casal: 'Casal',
  queen: 'Queen',
  king: 'King',
  berco: 'Berço',
  unico: '',
};
const stripAccents = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Descrição do item: nome do produto mais tamanho e cor que o nome ainda não
 * diz ("Jogo Casal Padrão 3 Peças" + Mescla), sem repetir "casal".
 */
export function itemDescription(item: NfeOrderItem): string {
  const baseName = item.productName;
  const extras = [
    SIZE_LABEL[item.variant?.size ?? ''] ?? item.variant?.size,
    item.variant?.colorName ?? item.variant?.color,
  ].filter((x): x is string => !!x && !stripAccents(baseName).includes(stripAccents(x)));
  return [baseName, ...extras].join(' ');
}

/** Correios: transportador das entregas por PAC e SEDEX (contrato da loja). */
const CORREIOS = {
  CNPJCPF: '34028316000103',
  xNome: 'EMPRESA BRASILEIRA DE CORREIOS E TELEGRAFOS',
  xEnder: 'SBN QUADRA 1 BLOCO A',
  xMun: 'Brasilia',
  UF: 'DF',
};

/**
 * Reparte `total` centavos entre pesos, proporcionalmente, sem perder
 * centavo (maior resto). Peso 0 recebe 0.
 */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map(w => (total * w) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length) {
    if (weights[order[k].i] > 0) {
      out[order[k].i]++;
      rest--;
    }
  }
  return out;
}

/** Data/hora no fuso de Brasília no formato que a SEFAZ aceita (com -03:00). */
export function brasiliaIso(date: Date): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(date)
    .reduce<Record<string, string>>((acc, x) => {
      acc[x.type] = x.value;
      return acc;
    }, {});
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`;
}

/** Dígito verificador da chave de acesso (módulo 11, pesos 2 a 9 da direita para a esquerda). */
export function accessKeyCheckDigit(base43: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = base43.length - 1; i >= 0; i--) {
    sum += Number(base43[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

/** Chave de acesso de 44 dígitos. */
export function buildAccessKey(
  uf: string,
  dhEmi: string,
  cnpj: string,
  serie: number,
  invoiceNumber: number,
  cNF: string,
): string {
  const aamm = dhEmi.slice(2, 4) + dhEmi.slice(5, 7);
  const base = `${UF_CODE[uf]}${aamm}${cnpj}55${String(serie).padStart(3, '0')}${String(invoiceNumber).padStart(9, '0')}1${cNF}`;
  return base + accessKeyCheckDigit(base);
}

/** Código numérico aleatório da chave (8 dígitos, diferente do número da nota). */
export function randomCNF(invoiceNumber: number): string {
  for (;;) {
    const c = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    if (Number(c) !== invoiceNumber) return c;
  }
}

/**
 * Notas emitidas a partir da data configurada levam os campos da reforma
 * tributária do Simples Nacional sem regime regular (NT 2026.005): cAtivSN em
 * cada item e o IBS/CBS no grupo gTribSN. MEI (CRT 4) não leva nenhum dos dois.
 */
export function isSimplesRtc(config: NfeConfig, dhEmi: string): boolean {
  return config.crt === 1 && dhEmi.slice(0, 10) >= config.rtcInicio;
}

/** PIS e COFINS acabam em 2027 (LC 214/25): a SEFAZ deixa de exigir os grupos. */
const noPisCofins = (dhEmi: string) => dhEmi.slice(0, 4) >= '2027';

/** `pct`% de `cents`, arredondado ao centavo, sem erro de ponto flutuante. */
export function pctOf(cents: number, pct: number): number {
  return Math.round((cents * Math.round(pct * 10000)) / 1_000_000);
}

/** Tributação do IBS/CBS de um item no Simples Nacional (CST, cClassTrib e alíquotas efetivas, em %). */
export interface IbsCbsSN {
  CST: string;
  cClassTrib: string;
  pIBSSN: number | null;
  pCBSSN: number;
}

interface BuildOptions {
  /**
   * Devolução: o IBS/CBS de cada item espelha o da nota da venda, por SKU
   * (NT 2026.005, item 2.4). SKU fora do mapa ou null: a venda não tinha o grupo.
   */
  espelho?: Map<string, IbsCbsSN | null>;
}

/** O IBS/CBS de cada item (por SKU) de uma nota montada por buildNfe, para a devolução espelhar. */
export function ibsCbsFromInvoice(nfe: unknown): Map<string, IbsCbsSN | null> {
  interface G {
    CST?: unknown;
    cClassTrib?: unknown;
    gTribSN?: { gIBSSN?: { pIBSSN?: unknown }; gCBSSN?: { pCBSSN?: unknown } };
  }
  const det = (nfe as { NFe?: { infNFe?: { det?: unknown } } } | null)?.NFe?.infNFe?.det;
  const items = (Array.isArray(det) ? det : det ? [det] : []) as Array<{
    prod?: { cProd?: unknown };
    imposto?: { IBSCBS?: G };
  }>;
  const map = new Map<string, IbsCbsSN | null>();
  for (const d of items) {
    const sku = typeof d?.prod?.cProd === 'string' ? d.prod.cProd : '';
    if (!sku || map.has(sku)) continue;
    const g = d.imposto?.IBSCBS;
    const pCBS = Number(g?.gTribSN?.gCBSSN?.pCBSSN);
    const pIBS = g?.gTribSN?.gIBSSN?.pIBSSN;
    map.set(
      sku,
      g && Number.isFinite(pCBS)
        ? {
            CST: String(g.CST),
            cClassTrib: String(g.cClassTrib),
            pIBSSN: pIBS == null ? null : Number(pIBS),
            pCBSSN: pCBS,
          }
        : null,
    );
  }
  return map;
}

/** Grupo IBSCBS do item com o gTribSN calculado sobre o valor do item. */
function ibsCbsItem(t: IbsCbsSN, baseCents: number) {
  const vIBS = t.pIBSSN == null ? 0 : pctOf(baseCents, t.pIBSSN);
  const vCBS = pctOf(baseCents, t.pCBSSN);
  return {
    vIBS,
    vCBS,
    IBSCBS: {
      CST: t.CST,
      cClassTrib: t.cClassTrib,
      gTribSN: {
        ...(t.pIBSSN == null ? {} : { gIBSSN: { pIBSSN: t.pIBSSN.toFixed(4), vIBSSN: amount(vIBS) } }),
        gCBSSN: { pCBSSN: t.pCBSSN.toFixed(4), vCBSSN: amount(vCBS) },
      },
    },
  };
}

interface Amounts {
  gross: number[];
  productsCents: number;
  shippingCents: number;
  discountCents: number;
  otherCents: number;
}

function amounts(order: NfeOrder): Amounts {
  const items = order.items ?? [];
  const gross = items.map(i => i.unitPrice * i.quantity);
  const productsCents = gross.reduce((a, b) => a + b, 0);
  const shippingCents = Math.max(0, order.shippingCents ?? 0);
  const discountCents = Math.max(
    0,
    order.discountCents ?? (order.pixDiscountCents ?? 0) + (order.couponDiscountCents ?? 0),
  );
  // O que o cliente pagou além de produtos − descontos + frete: o acréscimo
  // do parcelamento no cartão. Entra como "outras despesas acessórias".
  const otherCents = order.totalCents - (productsCents - discountCents + shippingCents);
  return { gross, productsCents, shippingCents, discountCents, otherCents };
}

/**
 * Tudo o que impede a nota de sair, antes de gastar um número. Vazio = ok.
 * (O município do cliente é conferido depois, pela consulta do CEP.)
 */
export function nfeProblems(
  order: NfeOrder,
  customer: NfeCustomer,
  config: NfeConfig,
  isHomologation: boolean,
  dhEmi = brasiliaIso(new Date()),
  opts: BuildOptions = {},
): string[] {
  const problems: string[] = [];
  const addr = order.address ?? {};
  const uf = (addr.state ?? '').trim().toUpperCase();
  if (!isValidCpf(digits(customer.cpf))) problems.push('CPF do cliente ausente ou inválido');
  if (!isHomologation && clean(customer.name, 60).length < 2) problems.push('nome do cliente');
  if (!isValidCep(addr.cep ?? '')) problems.push('CEP do endereço');
  if (!clean(addr.street, 60)) problems.push('rua do endereço');
  if (!clean(addr.number, 60)) problems.push('número do endereço');
  if (!clean(addr.neighborhood, 60)) problems.push('bairro do endereço');
  if (!clean(addr.city, 60)) problems.push('cidade do endereço');
  if (!UF_CODE[uf]) problems.push('UF do endereço');

  if (digits(config.cnpj).length !== 14) problems.push('CNPJ da loja (configurações)');
  if (clean(config.razaoSocial, 60).length < 2) problems.push('razão social (configurações)');
  if (!config.ie) problems.push('inscrição estadual (configurações)');
  if (!UF_CODE[config.ufEmitente]) problems.push('UF da loja (configurações)');
  if (!/^\d{7}$/.test(config.codMunicipio)) problems.push('código IBGE do município da loja (configurações)');
  if (!clean(config.logradouro, 60) || !clean(config.bairro, 60) || config.cep.length !== 8) {
    problems.push('endereço completo da loja (configurações)');
  }
  if (!/^\d{8}$/.test(config.ncm)) problems.push('NCM (8 dígitos, configurações)');
  // A nota usa os grupos de ICMS do Simples (CSOSN): regime normal não sai daqui.
  if (config.crt !== 1 && config.crt !== 4) {
    problems.push(
      `regime tributário CRT ${config.crt} (configurações): o site só emite para Simples Nacional (1) ou MEI (4)`,
    );
  }
  // Responsável técnico: obrigatório em SC (rejeição 972), com o telefone da loja.
  if (!/^\d{10,14}$/.test(config.telefone)) {
    problems.push(
      'telefone da loja com DDD (configurações, aba Minha loja), exigido pela SEFAZ no responsável técnico',
    );
  }
  if (isSimplesRtc(config, dhEmi) && !opts.espelho && (config.pIBSSN == null || config.pCBSSN == null)) {
    problems.push(
      'alíquotas efetivas do IBS e da CBS do Simples (configurações, reforma tributária), passadas pela contabilidade',
    );
  }

  const items = (order.items ?? []).filter(i => i.quantity > 0);
  if (items.length === 0) problems.push('pedido sem itens');
  if (items.length > 990) problems.push('pedido com itens demais para uma nota');
  if (items.some(i => !Number.isInteger(i.unitPrice) || i.unitPrice <= 0 || !Number.isInteger(i.quantity))) {
    problems.push('item com preço ou quantidade inválidos');
  }
  const a = amounts(order);
  if (typeof order.productsCents === 'number' && order.productsCents !== a.productsCents) {
    problems.push('soma dos itens diferente do valor de produtos do pedido');
  }
  if (a.discountCents > a.productsCents) problems.push('desconto maior que o valor dos produtos');
  if (a.otherCents < 0) problems.push('total do pedido menor que produtos − desconto + frete');
  return problems;
}

const PIS_NT = new Set(['04', '05', '06', '07', '08', '09']);

/** Monta a NF-e no formato da nfewizard-io. Lança NfeDataError se faltar algo. */
export function buildNfe(
  order: NfeOrder,
  customer: NfeCustomer,
  config: NfeConfig,
  id: NfeIdentity,
  opts: BuildOptions = {},
) {
  const problems = nfeProblems(order, customer, config, id.homologacao, id.dhEmi, opts);
  if (!/^\d{7}$/.test(id.cMunDest)) problems.push('código IBGE da cidade do cliente (CEP não encontrado)');
  if (problems.length > 0) throw new NfeDataError(problems);

  const addr = order.address!;
  const uf = addr.state!.trim().toUpperCase();
  const items = order.items.filter(i => i.quantity > 0);
  const a = amounts({ ...order, items });
  const discounts = apportion(a.discountCents, a.gross);
  const freights = apportion(a.shippingCents, a.gross);
  const others = apportion(a.otherCents, a.gross);
  // Valor do item na nota (vItem): base do IBS/CBS do Simples e dos tributos aproximados.
  const itemTotals = a.gross.map((g, i) => g - discounts[i] + freights[i] + others[i]);
  const interstate = uf !== config.ufEmitente;
  const cfop = Number(interstate ? config.cfopInterestadual : config.cfopInterno);
  const pickup = order.delivery?.carrier === 'pickup';
  const correios = /^correios_/.test(order.delivery?.carrier ?? '');
  const accessKey = buildAccessKey(config.ufEmitente, id.dhEmi, digits(config.cnpj), id.serie, id.numero, id.cNF);
  const pisGroup = (cst: string) => (PIS_NT.has(cst) ? 'NT' : 'Outr');
  const rtc = isSimplesRtc(config, id.dhEmi);
  const tribConfig: IbsCbsSN | null =
    rtc && config.pCBSSN != null
      ? { CST: config.rtcCst, cClassTrib: config.rtcClassTrib, pIBSSN: config.pIBSSN, pCBSSN: config.pCBSSN }
      : null;
  const tribs = items.map((item, i) => {
    // Notas antigas têm o SKU como código; as novas, o código curto.
    const mirrorOpt = opts.espelho;
    const k = productCode(item.sku);
    const t = mirrorOpt
      ? ((mirrorOpt.has(k) ? mirrorOpt.get(k) : mirrorOpt.get(clean(item.sku, 60))) ?? null)
      : tribConfig;
    return t ? ibsCbsItem(t, itemTotals[i]) : null;
  });
  const withIbsCbs = tribs.some(Boolean);
  const approxTaxes = config.tributosAprox;
  const totTrib = approxTaxes == null ? null : itemTotals.map(c => pctOf(c, approxTaxes));
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

  const det = items.map((item, i) => {
    const xProd = clean(itemDescription(item), 120);
    const pis = pisGroup(config.pisCofinsCst);
    const trib = tribs[i];
    return {
      prod: {
        cProd: productCode(item.sku),
        cEAN: 'SEM GTIN',
        xProd,
        NCM: config.ncm,
        CFOP: cfop,
        uCom: 'UN',
        qCom: item.quantity,
        vUnCom: amount(item.unitPrice),
        vProd: amount(a.gross[i]),
        cEANTrib: 'SEM GTIN',
        uTrib: 'UN',
        qTrib: item.quantity,
        vUnTrib: amount(item.unitPrice),
        ...(freights[i] > 0 ? { vFrete: amount(freights[i]) } : {}),
        ...(discounts[i] > 0 ? { vDesc: amount(discounts[i]) } : {}),
        ...(others[i] > 0 ? { vOutro: amount(others[i]) } : {}),
        indTot: 1,
        ...(rtc ? { cAtivSN: config.cAtivSN } : {}),
      },
      imposto: {
        ...(totTrib ? { vTotTrib: amount(totTrib[i]) } : {}),
        // CSOSN 900 (outros) tem grupo próprio; 102/103/300/400 usam o do 102.
        ICMS:
          config.csosn === '900'
            ? { ICMSSN900: { orig: Number(config.origem), CSOSN: 900 } }
            : { ICMSSN102: { orig: Number(config.origem), CSOSN: Number(config.csosn) as 102 } },
        ...(noPisCofins(id.dhEmi)
          ? {}
          : {
              PIS:
                pis === 'NT'
                  ? { PISNT: { CST: config.pisCofinsCst } }
                  : { PISOutr: { CST: config.pisCofinsCst, vBC: 0, pPIS: 0, vPIS: 0 } },
              COFINS:
                pis === 'NT'
                  ? { COFINSNT: { CST: config.pisCofinsCst } }
                  : { COFINSOutr: { CST: config.pisCofinsCst, vBC: 0, pCOFINS: 0, vCOFINS: 0 } },
            }),
        ...(trib ? { IBSCBS: trib.IBSCBS } : {}),
      },
      ...(item.note ? { infAdProd: clean(item.note, 500) } : {}),
      // Com IBS/CBS, todo item leva vItem (a soma é o vNFTot).
      ...(withIbsCbs ? { vItem: amount(itemTotals[i]) } : {}),
    };
  });
  const tribTot = { vIBS: sum(tribs.map(t => t?.vIBS ?? 0)), vCBS: sum(tribs.map(t => t?.vCBS ?? 0)) };
  const totTribSum = totTrib ? sum(totTrib) : 0;

  const zero = '0.00';
  const infNFe = {
    Id: accessKey,
    ide: {
      cUF: UF_CODE[config.ufEmitente],
      cNF: id.cNF,
      natOp: clean(config.naturezaOperacao, 60),
      mod: 55,
      serie: String(id.serie),
      nNF: id.numero,
      dhEmi: id.dhEmi,
      dhSaiEnt: id.dhEmi,
      tpNF: 1,
      idDest: interstate ? 2 : 1,
      cMunFG: Number(config.codMunicipio),
      tpImp: 1,
      tpEmis: 1,
      cDV: Number(accessKey.slice(-1)),
      tpAmb: id.homologacao ? 2 : 1,
      finNFe: 1,
      indFinal: 1,
      indPres: 2, // internet
      indIntermed: 0, // site próprio
      procEmi: 0,
      verProc: 'Mikma 1.0',
    },
    emit: {
      CNPJCPF: digits(config.cnpj),
      xNome: clean(config.razaoSocial, 60),
      ...(config.nomeFantasia ? { xFant: clean(config.nomeFantasia, 60) } : {}),
      enderEmit: {
        xLgr: clean(config.logradouro, 60),
        nro: clean(config.numero, 60),
        ...(config.complemento ? { xCpl: clean(config.complemento, 60) } : {}),
        xBairro: clean(config.bairro, 60),
        cMun: Number(config.codMunicipio),
        xMun: clean(config.municipio, 60),
        UF: config.ufEmitente,
        CEP: config.cep,
        cPais: 1058,
        xPais: 'BRASIL',
        ...(config.telefone.length >= 10 ? { fone: config.telefone.slice(0, 14) } : {}),
      },
      IE: config.ie,
      CRT: config.crt,
    },
    dest: {
      CNPJCPF: digits(customer.cpf),
      xNome: id.homologacao ? HOMOLOGATION_RECIPIENT_NAME : clean(customer.name, 60),
      enderDest: {
        xLgr: clean(addr.street, 60),
        nro: clean(addr.number, 60),
        ...(clean(addr.complement, 60) ? { xCpl: clean(addr.complement, 60) } : {}),
        xBairro: clean(addr.neighborhood, 60),
        cMun: Number(id.cMunDest),
        xMun: clean(addr.city, 60),
        UF: uf,
        CEP: digits(addr.cep),
        cPais: 1058,
        xPais: 'BRASIL',
        ...(digits(customer.phone).length >= 10 ? { fone: digits(customer.phone).slice(0, 14) } : {}),
      },
      indIEDest: 9, // não contribuinte
      ...(customer.email ? { email: clean(customer.email, 60) } : {}),
    },
    det,
    total: {
      ICMSTot: {
        vBC: zero,
        vICMS: zero,
        vICMSDeson: zero,
        vFCP: zero,
        vBCST: zero,
        vST: zero,
        vFCPST: zero,
        vFCPSTRet: zero,
        vProd: amount(a.productsCents),
        vFrete: amount(a.shippingCents),
        vSeg: zero,
        vDesc: amount(a.discountCents),
        vII: zero,
        vIPI: zero,
        vIPIDevol: zero,
        vPIS: zero,
        vCOFINS: zero,
        vOutro: amount(a.otherCents),
        vNF: amount(order.totalCents),
        ...(totTrib ? { vTotTrib: amount(totTribSum) } : {}),
      },
      // Simples sem regime regular: sem gIBSCBS nos itens, então a base é zero.
      ...(withIbsCbs
        ? {
            IBSCBSTot: { vBCIBSCBS: zero, gTribSN: { vIBSSN: amount(tribTot.vIBS), vCBSSN: amount(tribTot.vCBS) } },
            vNFTot: amount(sum(itemTotals)),
          }
        : {}),
    },
    // Retirada na loja: sem frete. Entrega: contratada pela loja (CIF), num
    // pacote; pelos Correios, com a transportadora no quadro do DANFE.
    transp: pickup
      ? { modFrete: 9 }
      : {
          modFrete: 0,
          ...(correios ? { transporta: CORREIOS } : {}),
          vol: [{ qVol: 1, esp: 'PACOTE', ...(config.nomeFantasia ? { marca: clean(config.nomeFantasia, 60) } : {}) }],
        },
    pag: {
      detPag: {
        indPag: 0,
        // 17 = PIX dinâmico; 03 = cartão de crédito. Pagamento não integrado
        // à automação (feito pela AbacatePay).
        tPag: order.payment?.method === 'pix' ? '17' : '03',
        vPag: amount(order.totalCents),
        card: { tpIntegra: '2' as const },
      },
    },
    infAdic: {
      infCpl: clean(
        [
          config.infoAdicional,
          `Pedido ${order.id.slice(-8).toUpperCase()}.`,
          totTrib
            ? `Valor aproximado dos tributos: R$ ${amountBr(totTribSum)} (${String(approxTaxes).replace('.', ',')}%), Lei 12.741/2012.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        2000,
      ),
    },
    // Responsável técnico: o sistema é da própria loja (exigido em SC).
    infRespTec: {
      CNPJ: digits(config.cnpj),
      xContato: clean(config.razaoSocial, 60),
      email: clean(config.respTecEmail, 60),
      fone: config.telefone.slice(0, 14),
    },
  };

  return { chave: accessKey, nfe: { indSinc: 1, idLote: id.numero, NFe: { infNFe } } };
}

/**
 * Quanto as peças valeram na nota da venda: preço menos a parte do desconto
 * mais a parte do acréscimo do cartão, por linha, proporcional à quantidade
 * que voltou (sem o frete). Peça que não está no pedido vai pelo preço.
 */
export function soldAmount(order: NfeOrder, soldItems: NfeOrderItem[]): number {
  const a = amounts(order);
  const discounts = apportion(a.discountCents, a.gross);
  const others = apportion(Math.max(0, a.otherCents), a.gross);
  return soldItems.reduce((total, p) => {
    const i = order.items.findIndex(v => v.sku === p.sku);
    const line = order.items[i];
    if (!line || line.quantity <= 0) return total + p.unitPrice * p.quantity;
    const net = a.gross[i] - discounts[i] + others[i];
    return total + Math.round((net * Math.min(p.quantity, line.quantity)) / line.quantity);
  }, 0);
}

interface ReturnNfeInput {
  /** Peças que voltaram, com o preço da venda. */
  items: NfeOrderItem[];
  /** Valor devolvido ao cliente (centavos). */
  valorCents: number;
  /** Voltou o pedido inteiro: o frete da venda entra na devolução. */
  inteira: boolean;
  /** Chave da nota da venda. */
  refChave: string;
  /** Referência para as informações complementares. */
  returnId: string;
  /**
   * IBS/CBS dos itens da nota da venda (ibsCbsFromInvoice), que a devolução
   * espelha. Sem o conteúdo da venda: undefined, e vale a configuração.
   */
  espelho?: Map<string, IbsCbsSN | null>;
}

/**
 * Nota de devolução de venda (entrada das peças devolvidas pelo cliente),
 * referenciando a nota da venda. Mesmo emitente e mesmo cliente; CFOP,
 * CSOSN e natureza da devolução vêm das configurações (confirme com a
 * contabilidade). Sem pagamento (tPag 90).
 */
export function buildReturnNfe(
  order: NfeOrder,
  dev: ReturnNfeInput,
  customer: NfeCustomer,
  config: NfeConfig,
  id: NfeIdentity,
) {
  const productsCents = dev.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const shippingCents = dev.inteira ? Math.max(0, order.shippingCents ?? 0) : 0;
  const gross = productsCents + shippingCents;
  const pseudo: NfeOrder = {
    ...order,
    items: dev.items,
    productsCents,
    shippingCents,
    // O que não voltou (desconto da venda) entra como desconto; o que voltou a
    // mais (juros do cartão) como outras despesas, igual à nota da venda.
    discountCents: Math.max(0, gross - dev.valorCents),
    pixDiscountCents: 0,
    couponDiscountCents: 0,
    totalCents: dev.valorCents,
  };
  const devConfig: NfeConfig = {
    ...config,
    cfopInterno: config.devCfopInterno,
    cfopInterestadual: config.devCfopInterestadual,
    csosn: config.devCsosn,
    naturezaOperacao: config.devNaturezaOperacao,
    infoAdicional: `${config.infoAdicional} Devolução de venda referente à NF-e ${dev.refChave}.`,
    // Tributos aproximados (Lei 12.741) são da venda ao consumidor, não da devolução.
    tributosAprox: null,
  };
  const built = buildNfe(pseudo, customer, devConfig, id, { espelho: dev.espelho });
  const inf = built.nfe.NFe.infNFe as Record<string, unknown> & {
    ide: Record<string, unknown>;
    transp: unknown;
    pag: unknown;
  };
  inf.ide = { ...inf.ide, tpNF: 0, finNFe: 4, indPres: 9, NFref: { refNFe: dev.refChave } };
  inf.transp = { modFrete: 9 };
  inf.pag = { detPag: { tPag: '90', vPag: '0.00' } };
  return built;
}
