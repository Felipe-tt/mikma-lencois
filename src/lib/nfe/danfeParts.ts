// Leitura do XML, formatos e o lápis (Drawing) da DANFE (danfe.ts).
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { XMLParser } from 'fast-xml-parser';

import { onlyDigits } from '@/lib/shared/masks';

type Obj = Record<string, unknown>;

// ---------- leitura (XML autorizado ou objeto NFe + protocolo) ----------

/** Desembrulha listas de um item e nós de texto ({ _: '...' }) do xml2js. */
function un(v: unknown): unknown {
  let x = v;
  while (Array.isArray(x)) x = x[0];
  if (x && typeof x === 'object' && '_' in (x as Obj)) return (x as Obj)._;
  return x;
}
export function o(v: unknown): Obj {
  const x = un(v);
  return x && typeof x === 'object' ? (x as Obj) : {};
}
export function s(v: unknown): string {
  const x = un(v);
  return x === undefined || x === null || typeof x === 'object' ? '' : String(x);
}
export function asList(v: unknown): Obj[] {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(o);
}

export function readNfe(source: unknown): { inf: Obj; prot: Obj } {
  if (typeof source === 'string') {
    const doc = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '',
      removeNSPrefix: true,
      parseTagValue: false,
      parseAttributeValue: false,
      trimValues: true,
    }).parse(source) as Obj;
    const root = o(doc.nfeProc ?? doc);
    return { inf: o(o(root.NFe).infNFe), prot: o(o(root.protNFe).infProt) };
  }
  const f = o(source);
  const prot = o(f.protNFe);
  return { inf: o(o(f.NFe).infNFe), prot: 'infProt' in prot ? o(prot.infProt) : prot };
}

// ---------- formatação ----------

export function doc(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v;
}
export function cep(v: string): string {
  const d = onlyDigits(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v;
}
export function phoneLabel(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
}
export function num(v: string, decimals = 2): string {
  const n = Number(v || 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
function formatQty(v: string): string {
  const n = Number(v || 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}
/** "2026-12-10T15:18:08-03:00" para { data: "10/12/2026", hora: "15:18:08" }, sem mexer no fuso. */
export function splitDateTime(v: string): { data: string; hora: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return { data: '', hora: '' };
  return { data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] ? `${m[4]}:${m[5]}:${m[6]}` : '' };
}
export const spacedKey = (c: string) => onlyDigits(c).replace(/(\d{4})(?=\d)/g, '$1 ');
export const invoiceNumber = (n: string) =>
  onlyDigits(n)
    .padStart(9, '0')
    .replace(/^(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3');

export const SHIPPING_MODE: Record<string, string> = {
  '0': '0 - Remetente',
  '1': '1 - Destinatário',
  '2': '2 - Terceiros',
  '3': '3 - Próprio remetente',
  '4': '4 - Próprio destinatário',
  '9': '9 - Sem frete',
};
export const CRT: Record<string, string> = {
  '1': '1 - Simples Nacional',
  '2': '2 - Simples Nacional, excesso de sublimite',
  '3': '3 - Regime normal',
  '4': '4 - Simples Nacional, MEI',
};

// ---------- desenho ----------

export const PAGE = { w: 595.28, h: 841.89 };
export const M = 14;
export const L = PAGE.w - 2 * M;
export const COLOR = { linha: '#333333', rotulo: '#555555', texto: '#000000', fundo: '#f1f1f1', marca: '#cfcfcf' };
export const H = 22; // altura de um campo de uma linha

type Al = 'left' | 'center' | 'right';
interface FieldOptions {
  al?: Al;
  tam?: number;
  negrito?: boolean;
  fundo?: boolean;
}

export class Drawing {
  constructor(readonly d: PDFKit.PDFDocument) {}

  box(x: number, y: number, w: number, h: number, fill = false) {
    if (fill) this.d.save().rect(x, y, w, h).fill(COLOR.fundo).restore();
    this.d.save().lineWidth(0.5).strokeColor(COLOR.linha).rect(x, y, w, h).stroke().restore();
  }

  text(
    t: string,
    x: number,
    y: number,
    w: number,
    op: { tam?: number; negrito?: boolean; al?: Al; cor?: string; h?: number } = {},
  ) {
    this.d
      .font(op.negrito ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(op.tam ?? 8)
      .fillColor(op.cor ?? COLOR.texto)
      .text(t, x, y, {
        width: w,
        align: op.al ?? 'left',
        lineGap: 0.5,
        ...(op.h ? { height: op.h, ellipsis: true } : { lineBreak: true }),
      });
  }

  /** Campo com rótulo pequeno em cima e valor embaixo. */
  field(x: number, y: number, w: number, label: string, value: string, op: FieldOptions = {}, h = H) {
    this.box(x, y, w, h, op.fundo);
    this.text(label, x + 2.5, y + 2, w - 5, { tam: 5.2, cor: COLOR.rotulo, h: 7 });
    const size = op.tam ?? 8.5;
    this.d.font(op.negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    // Encolhe o valor até caber numa linha.
    let t = size;
    while (t > 5.5 && this.d.fontSize(t).widthOfString(value) > w - 6) t -= 0.25;
    this.text(value, x + 3, y + h - t - 3.5, w - 6, { tam: t, negrito: op.negrito, al: op.al ?? 'left', h: t + 2 });
  }

  /** Linha de campos lado a lado; larguras relativas. */
  row(y: number, fields: Array<[string, string, number, FieldOptions?]>, h = H) {
    const total = fields.reduce((a, c) => a + c[2], 0);
    let x = M;
    fields.forEach(([r, v, weight, op], i) => {
      const w = i === fields.length - 1 ? M + L - x : (L * weight) / total;
      this.field(x, y, w, r, v, op, h);
      x += w;
    });
    return y + h;
  }

  title(y: number, t: string) {
    this.text(t, M, y + 3, L, { tam: 6.5, negrito: true });
    return y + 11;
  }
}

// colunas da tabela de produtos
export const COLS: Array<{ k: string; r: string; w: number; al: Al }> = [
  { k: 'cod', r: 'CÓDIGO', w: 62, al: 'left' },
  { k: 'desc', r: 'DESCRIÇÃO DO PRODUTO / SERVIÇO', w: 0, al: 'left' },
  { k: 'ncm', r: 'NCM/SH', w: 38, al: 'center' },
  { k: 'cst', r: 'CSOSN', w: 26, al: 'center' },
  { k: 'cfop', r: 'CFOP', w: 24, al: 'center' },
  { k: 'un', r: 'UN', w: 20, al: 'center' },
  { k: 'q', r: 'QTD.', w: 28, al: 'right' },
  { k: 'vun', r: 'V. UNIT.', w: 40, al: 'right' },
  { k: 'vtot', r: 'V. TOTAL', w: 42, al: 'right' },
  { k: 'bc', r: 'BC ICMS', w: 34, al: 'right' },
  { k: 'vicms', r: 'V. ICMS', w: 30, al: 'right' },
  { k: 'vipi', r: 'V. IPI', w: 28, al: 'right' },
  { k: 'aicms', r: '% ICMS', w: 26, al: 'right' },
  { k: 'aipi', r: '% IPI', w: 24, al: 'right' },
];
COLS[1].w = L - COLS.reduce((a, c) => a + c.w, 0);
export const ITEM_FONT_SIZE = 6.5;

export function parseItems(inf: Obj) {
  return asList(inf.det).map(det => {
    const p = o(det.prod);
    const imp = o(det.imposto);
    const icms = o(Object.values(o(imp.ICMS))[0]);
    const ipi = o(o(imp.IPI).IPITrib);
    const cst = s(icms.CSOSN) || `${s(icms.orig)}${s(icms.CST)}`;
    const extra = s(det.infAdProd);
    return {
      cod: s(p.cProd),
      desc: extra ? `${s(p.xProd)}\n${extra}` : s(p.xProd),
      ncm: s(p.NCM),
      cst,
      cfop: s(p.CFOP),
      un: s(p.uCom),
      q: formatQty(s(p.qCom)),
      vun: num(s(p.vUnCom)),
      vtot: num(s(p.vProd)),
      bc: num(s(icms.vBC)),
      vicms: num(s(icms.vICMS)),
      vipi: num(s(ipi.vIPI)),
      aicms: num(s(icms.pICMS)),
      aipi: num(s(ipi.pIPI)),
    } as Record<string, string>;
  });
}

export async function logo(): Promise<Buffer | null> {
  try {
    return await readFile(path.join(process.cwd(), 'src/lib/nfe/assets/logo-danfe.png'));
  } catch {
    return null;
  }
}
