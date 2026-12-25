// Códigos, contas e textos da NF-e (payload.ts monta a nota com eles).
import { onlyDigits } from '@/lib/shared/masks';
import { TIME_ZONE } from '@/lib/utils/format';

import type { NfeConfig } from './config';
import type { NfeOrderItem } from './payload';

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

export const amount = (cents: number) => (cents / 100).toFixed(2);
export const amountBr = (cents: number) => amount(cents).replace('.', ',');
export const digits = (v: string | undefined) => onlyDigits(v ?? '');
// A SEFAZ recusa quebras de linha, caracteres de controle e espaços nas pontas.
export const clean = (v: string | undefined, max: number) =>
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
export const CORREIOS = {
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
export const noPisCofins = (dhEmi: string) => dhEmi.slice(0, 4) >= '2027';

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

export interface BuildOptions {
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
  const items = (Array.isArray(det) ? det : [det].filter(Boolean)) as Array<{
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
export function ibsCbsItem(t: IbsCbsSN, baseCents: number) {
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
