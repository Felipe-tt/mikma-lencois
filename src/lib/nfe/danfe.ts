import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { XMLParser } from 'fast-xml-parser';
import PDFDocument from 'pdfkit';

import { onlyDigits } from '@/lib/shared/masks';

import { code128c } from './code128';

/**
 * DANFE retrato (MOC, Anexo II) desenhada aqui mesmo, com pdfkit.
 * Datas e horas saem como estão no XML (hora local do emissor), nunca
 * convertidas pelo fuso do servidor.
 */

type Obj = Record<string, unknown>;
export interface DanfeOptions {
  cancelada?: boolean;
}

// ---------- leitura (XML autorizado ou objeto NFe + protocolo) ----------

/** Desembrulha listas de um item e nós de texto ({ _: '...' }) do xml2js. */
function un(v: unknown): unknown {
  let x = v;
  while (Array.isArray(x)) x = x[0];
  if (x && typeof x === 'object' && '_' in (x as Obj)) return (x as Obj)._;
  return x;
}
function o(v: unknown): Obj {
  const x = un(v);
  return x && typeof x === 'object' ? (x as Obj) : {};
}
function s(v: unknown): string {
  const x = un(v);
  return x === undefined || x === null || typeof x === 'object' ? '' : String(x);
}
function asList(v: unknown): Obj[] {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(o);
}

function readNfe(source: unknown): { inf: Obj; prot: Obj } {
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

function doc(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v;
}
function cep(v: string): string {
  const d = onlyDigits(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v;
}
function phoneLabel(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
}
function num(v: string, decimals = 2): string {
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
function splitDateTime(v: string): { data: string; hora: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return { data: '', hora: '' };
  return { data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] ? `${m[4]}:${m[5]}:${m[6]}` : '' };
}
const spacedKey = (c: string) => onlyDigits(c).replace(/(\d{4})(?=\d)/g, '$1 ');
const invoiceNumber = (n: string) =>
  onlyDigits(n)
    .padStart(9, '0')
    .replace(/^(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3');

const SHIPPING_MODE: Record<string, string> = {
  '0': '0 - Remetente',
  '1': '1 - Destinatário',
  '2': '2 - Terceiros',
  '3': '3 - Próprio remetente',
  '4': '4 - Próprio destinatário',
  '9': '9 - Sem frete',
};
const CRT: Record<string, string> = {
  '1': '1 - Simples Nacional',
  '2': '2 - Simples Nacional, excesso de sublimite',
  '3': '3 - Regime normal',
  '4': '4 - Simples Nacional, MEI',
};

// ---------- desenho ----------

const PAGE = { w: 595.28, h: 841.89 };
const M = 14;
const L = PAGE.w - 2 * M;
const COLOR = { linha: '#333333', rotulo: '#555555', texto: '#000000', fundo: '#f1f1f1', marca: '#cfcfcf' };
const H = 22; // altura de um campo de uma linha

type Al = 'left' | 'center' | 'right';
interface FieldOptions {
  al?: Al;
  tam?: number;
  negrito?: boolean;
  fundo?: boolean;
}

class Drawing {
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
const COLS: Array<{ k: string; r: string; w: number; al: Al }> = [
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
const ITEM_FONT_SIZE = 6.5;

function parseItems(inf: Obj) {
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

async function logo(): Promise<Buffer | null> {
  try {
    return await readFile(path.join(process.cwd(), 'src/lib/nfe/assets/logo-danfe.png'));
  } catch {
    return null;
  }
}

export async function generateDanfe(source: unknown, options: DanfeOptions = {}): Promise<Buffer> {
  const { inf, prot } = readNfe(source);
  const ide = o(inf.ide),
    emit = o(inf.emit),
    dest = o(inf.dest);
  const ee = o(emit.enderEmit),
    ed = o(dest.enderDest);
  const tot = o(o(inf.total).ICMSTot),
    transp = o(inf.transp),
    addInfo = o(inf.infAdic);
  const accessKey = onlyDigits(s(inf.Id)) || onlyDigits(s(prot.chNFe));
  const isHomologation = s(ide.tpAmb) === '2';
  const nNF = invoiceNumber(s(ide.nNF));
  const serie = onlyDigits(s(ide.serie)).padStart(3, '0');
  const issuedAt = splitDateTime(s(ide.dhEmi));
  const departedAt = splitDateTime(s(ide.dhSaiEnt));
  const receivedAt = splitDateTime(s(prot.dhRecbto));
  const rows = parseItems(inf);
  const imgLogo = await logo();

  const pdf = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: `DANFE ${nNF}`, Author: s(emit.xNome) },
  });
  const chunks: Buffer[] = [];
  pdf.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((res, rej) => {
    pdf.on('end', () => res(Buffer.concat(chunks)));
    pdf.on('error', rej);
  });
  const D = new Drawing(pdf);

  // Alturas das linhas de item, para saber quantas folhas vão sair.
  const measure = pdf.font('Helvetica');
  const altItem = (it: Record<string, string>) => {
    measure.fontSize(ITEM_FONT_SIZE);
    const hd = measure.heightOfString(it.desc, { width: COLS[1].w - 4, lineGap: 0.5 });
    const hc = measure.heightOfString(it.cod, { width: COLS[0].w - 4, lineGap: 0.5 });
    return Math.max(hd, hc) + 5;
  };
  const heights = rows.map(altItem);

  const Y_ADDITIONAL = PAGE.h - M - 78; // dados adicionais no pé da primeira folha
  const TABLE_HEADER_H = 16;

  // ---------- cabeçalho completo (folha 1) ----------
  function receiptStub(y: number) {
    const wRight = 110;
    const wLeft = L - wRight;
    D.box(M, y, wLeft, 24);
    D.text(
      `RECEBEMOS DE ${s(emit.xNome).toUpperCase()} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO`,
      M + 3,
      y + 3,
      wLeft - 6,
      { tam: 5.8 },
    );
    D.text(
      `Emissão: ${issuedAt.data}   Destinatário: ${s(dest.xNome)}   Valor total: R$ ${num(s(tot.vNF))}`,
      M + 3,
      y + 14,
      wLeft - 6,
      { tam: 6.5, h: 8 },
    );
    D.field(M, y + 24, 110, 'DATA DE RECEBIMENTO', '', {}, 26);
    D.field(M + 110, y + 24, wLeft - 110, 'IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', '', {}, 26);
    D.box(M + wLeft, y, wRight, 50);
    D.text('NF-e', M + wLeft, y + 6, wRight, { tam: 13, negrito: true, al: 'center' });
    D.text(`Nº ${nNF}`, M + wLeft, y + 24, wRight, { tam: 9, negrito: true, al: 'center' });
    D.text(`Série ${serie}`, M + wLeft, y + 36, wRight, { tam: 8, al: 'center' });
    const yc = y + 56;
    pdf
      .save()
      .lineWidth(0.5)
      .dash(2, { space: 2 })
      .strokeColor('#888')
      .moveTo(M, yc)
      .lineTo(M + L, yc)
      .stroke()
      .undash()
      .restore();
    return yc + 6;
  }

  function danfeBox(y: number, page: number, pageCount: number, h: number) {
    const wE = 232,
      wM = 104,
      wD = L - wE - wM;
    const xM = M + wE,
      xD = xM + wM;
    // Emitente
    D.box(M, y, wE, h);
    let ty = y + 5;
    if (imgLogo) {
      pdf.image(imgLogo, M + (wE - 96) / 2, ty, { fit: [96, 29], align: 'center' });
      ty += 33;
    }
    D.text(s(emit.xNome).toUpperCase(), M + 4, ty, wE - 8, { tam: 8.5, negrito: true, al: 'center' });
    ty = pdf.y + 2;
    const end1 = `${s(ee.xLgr)}, ${s(ee.nro)}${s(ee.xCpl) ? ` - ${s(ee.xCpl)}` : ''}`;
    const end2 = `${s(ee.xBairro)} - ${s(ee.xMun)}/${s(ee.UF)} - CEP ${cep(s(ee.CEP))}`;
    // E-mail de contato: o do responsável técnico quando é a própria loja.
    const rt = o(inf.infRespTec);
    const email =
      onlyDigits(s(rt.CNPJ)) && onlyDigits(s(rt.CNPJ)) === onlyDigits(s(emit.CNPJ) || s(emit.CNPJCPF))
        ? s(rt.email)
        : '';
    const contact = [s(ee.fone) ? `Fone: ${phoneLabel(s(ee.fone))}` : '', email].filter(Boolean).join('  ·  ');
    D.text(`${end1}\n${end2}${contact ? `\n${contact}` : ''}`, M + 4, ty, wE - 8, { tam: 7, al: 'center' });

    // DANFE
    D.box(xM, y, wM, h);
    D.text('DANFE', xM, y + 5, wM, { tam: 12, negrito: true, al: 'center' });
    D.text('Documento Auxiliar da\nNota Fiscal Eletrônica', xM + 2, y + 20, wM - 4, { tam: 6.3, al: 'center' });
    D.text('0 - Entrada\n1 - Saída', xM + 10, y + 42, 50, { tam: 6.8 });
    D.box(xM + 66, y + 41, 20, 18);
    D.text(s(ide.tpNF), xM + 66, y + 45, 20, { tam: 10, negrito: true, al: 'center' });
    D.text(`Nº ${nNF}`, xM, y + 65, wM, { tam: 8, negrito: true, al: 'center' });
    D.text(`Série ${serie}`, xM, y + 76, wM, { tam: 7.5, al: 'center' });
    D.text(`Folha ${page}/${pageCount}`, xM, y + 86, wM, { tam: 7, al: 'center' });

    // Código de barras, chave e consulta
    D.box(xD, y, wD, 44);
    if (accessKey.length === 44) {
      const barcode = code128c(accessKey);
      const barWidth = wD - 24;
      const mod = barWidth / barcode.length;
      pdf.save().fillColor('#000');
      let x = xD + 12;
      for (const b of barcode) {
        if (b === '1') pdf.rect(x, y + 6, mod + 0.01, 32).fill();
        x += mod;
      }
      pdf.restore();
    }
    D.field(xD, y + 44, wD, 'CHAVE DE ACESSO', spacedKey(accessKey), { al: 'center', negrito: true, tam: 8.2 });
    D.box(xD, y + 66, wD, h - 66);
    D.text(
      'Consulta de autenticidade no portal nacional da NF-e\nwww.nfe.fazenda.gov.br/portal ou no site da SEFAZ autorizadora',
      xD + 4,
      y + 70,
      wD - 8,
      { tam: 6.8, al: 'center' },
    );
    return y + h;
  }

  function fullHeader(pageCount: number) {
    let y = receiptStub(M);
    y = danfeBox(y, 1, pageCount, 98);
    const protocolText = s(prot.nProt) ? `${s(prot.nProt)}  ${receivedAt.data} ${receivedAt.hora}` : '';
    y = D.row(y, [
      ['NATUREZA DA OPERAÇÃO', s(ide.natOp), 336],
      ['PROTOCOLO DE AUTORIZAÇÃO DE USO', protocolText, 231, { al: 'center' }],
    ]);
    y = D.row(y, [
      ['INSCRIÇÃO ESTADUAL', s(emit.IE), 1],
      ['INSC. ESTADUAL DO SUBST. TRIBUTÁRIO', s(emit.IEST), 1],
      ['CNPJ', doc(s(emit.CNPJ) || s(emit.CPF)), 1],
      ['REGIME TRIBUTÁRIO', CRT[s(emit.CRT)] ?? s(emit.CRT), 1],
    ]);

    y = D.title(y + 2, 'DESTINATÁRIO / REMETENTE');
    y = D.row(y, [
      ['NOME / RAZÃO SOCIAL', s(dest.xNome), 5],
      ['CNPJ / CPF', doc(s(dest.CNPJ) || s(dest.CPF) || s(dest.idEstrangeiro)), 1.6],
      ['DATA DA EMISSÃO', issuedAt.data, 1.1, { al: 'center' }],
    ]);
    y = D.row(y, [
      ['ENDEREÇO', `${s(ed.xLgr)}, ${s(ed.nro)}${s(ed.xCpl) ? ` - ${s(ed.xCpl)}` : ''}`, 3.4],
      ['BAIRRO / DISTRITO', s(ed.xBairro), 1.6],
      ['CEP', cep(s(ed.CEP)), 1, { al: 'center' }],
      ['DATA DA SAÍDA', departedAt.data, 1.1, { al: 'center' }],
    ]);
    y = D.row(y, [
      ['MUNICÍPIO', s(ed.xMun), 2.6],
      ['UF', s(ed.UF), 0.5, { al: 'center' }],
      ['TELEFONE', phoneLabel(s(ed.fone)), 1.5],
      ['INSCRIÇÃO ESTADUAL', s(dest.IE), 1.5],
      ['HORA DA SAÍDA', departedAt.hora, 1.1, { al: 'center' }],
    ]);

    const dups = asList(o(inf.cobr).dup);
    if (dups.length) {
      y = D.title(y + 2, 'FATURA / DUPLICATAS');
      const w = L / Math.min(dups.length, 6);
      dups.slice(0, 6).forEach((dp, i) => {
        D.field(M + i * w, y, w, `Nº ${s(dp.nDup)}  VENC. ${splitDateTime(s(dp.dVenc)).data}`, `R$ ${num(s(dp.vDup))}`);
      });
      y += H;
    }

    y = D.title(y + 2, 'CÁLCULO DO IMPOSTO');
    y = D.row(y, [
      ['BASE DE CÁLC. DO ICMS', num(s(tot.vBC)), 1, { al: 'right' }],
      ['VALOR DO ICMS', num(s(tot.vICMS)), 1, { al: 'right' }],
      ['BASE DE CÁLC. ICMS ST', num(s(tot.vBCST)), 1, { al: 'right' }],
      ['VALOR DO ICMS ST', num(s(tot.vST)), 1, { al: 'right' }],
      ['V. APROX. DOS TRIBUTOS', num(s(tot.vTotTrib)), 1, { al: 'right' }],
      ['VALOR TOTAL DOS PRODUTOS', num(s(tot.vProd)), 1.3, { al: 'right', negrito: true }],
    ]);
    y = D.row(y, [
      ['VALOR DO FRETE', num(s(tot.vFrete)), 1, { al: 'right' }],
      ['VALOR DO SEGURO', num(s(tot.vSeg)), 1, { al: 'right' }],
      ['DESCONTO', num(s(tot.vDesc)), 1, { al: 'right' }],
      ['OUTRAS DESPESAS', num(s(tot.vOutro)), 1, { al: 'right' }],
      ['VALOR DO IPI', num(s(tot.vIPI)), 1, { al: 'right' }],
      ['VALOR TOTAL DA NOTA', num(s(tot.vNF)), 1.3, { al: 'right', negrito: true, fundo: true }],
    ]);

    const carrier = o(transp.transporta),
      vol = o(asList(transp.vol)[0]),
      vehicle = o(transp.veicTransp);
    y = D.title(y + 2, 'TRANSPORTADOR / VOLUMES TRANSPORTADOS');
    y = D.row(y, [
      ['NOME / RAZÃO SOCIAL', s(carrier.xNome), 3],
      ['FRETE POR CONTA', SHIPPING_MODE[s(transp.modFrete)] ?? s(transp.modFrete), 1.5],
      ['CÓDIGO ANTT', s(vehicle.RNTC), 1],
      ['PLACA DO VEÍCULO', s(vehicle.placa), 1],
      ['UF', s(vehicle.UF), 0.45, { al: 'center' }],
      ['CNPJ / CPF', doc(s(carrier.CNPJ) || s(carrier.CPF)), 1.6],
    ]);
    y = D.row(y, [
      ['ENDEREÇO', s(carrier.xEnder), 3],
      ['MUNICÍPIO', s(carrier.xMun), 2.5],
      ['UF', s(carrier.UF), 0.45, { al: 'center' }],
      ['INSCRIÇÃO ESTADUAL', s(carrier.IE), 1.6],
    ]);
    y = D.row(y, [
      ['QUANTIDADE', s(vol.qVol), 1, { al: 'right' }],
      ['ESPÉCIE', s(vol.esp), 1.4],
      ['MARCA', s(vol.marca), 1.4],
      ['NUMERAÇÃO', s(vol.nVol), 1.4],
      ['PESO BRUTO', s(vol.pesoB) ? num(s(vol.pesoB), 3) : '', 1.1, { al: 'right' }],
      ['PESO LÍQUIDO', s(vol.pesoL) ? num(s(vol.pesoL), 3) : '', 1.1, { al: 'right' }],
    ]);
    return D.title(y + 2, 'DADOS DOS PRODUTOS / SERVIÇOS');
  }

  // ---------- cabeçalho curto (folhas seguintes) ----------
  function shortHeader(page: number, pageCount: number) {
    const y = danfeBox(M, page, pageCount, 98);
    return D.title(y + 2, 'DADOS DOS PRODUTOS / SERVIÇOS (CONTINUAÇÃO)');
  }

  function tableHeader(y: number) {
    let x = M;
    for (const c of COLS) {
      D.box(x, y, c.w, TABLE_HEADER_H, true);
      D.text(c.r, x + 1.5, y + 4, c.w - 3, { tam: 5.2, negrito: true, al: 'center', cor: COLOR.rotulo, h: 10 });
      x += c.w;
    }
    return y + TABLE_HEADER_H;
  }

  function itemRow(y: number, it: Record<string, string>, h: number) {
    let x = M;
    for (const c of COLS) {
      pdf
        .save()
        .lineWidth(0.5)
        .strokeColor(COLOR.linha)
        .moveTo(x, y)
        .lineTo(x, y + h)
        .stroke()
        .restore();
      const t = it[c.k] ?? '';
      if (c.k === 'cod' || c.k === 'desc') {
        D.text(t, x + 2, y + 2.5, c.w - 4, { tam: ITEM_FONT_SIZE });
      } else {
        D.text(t, x + 1.5, y + 2.5, c.w - 3, { tam: ITEM_FONT_SIZE, al: c.al, h: ITEM_FONT_SIZE + 2 });
      }
      x += c.w;
    }
    pdf
      .save()
      .lineWidth(0.5)
      .strokeColor(COLOR.linha)
      .moveTo(M + L, y)
      .lineTo(M + L, y + h)
      .stroke()
      .lineWidth(0.25)
      .strokeColor('#bbbbbb')
      .moveTo(M, y + h)
      .lineTo(M + L, y + h)
      .stroke()
      .restore();
    return y + h;
  }

  function closeTable(yTop: number, yEnd: number, yBase: number) {
    // Prolonga as colunas até o fim da área de itens e fecha a caixa.
    let x = M;
    pdf.save().lineWidth(0.5).strokeColor(COLOR.linha);
    for (const c of COLS) {
      pdf.moveTo(x, yEnd).lineTo(x, yBase).stroke();
      x += c.w;
    }
    pdf
      .moveTo(M + L, yEnd)
      .lineTo(M + L, yBase)
      .stroke();
    pdf
      .rect(M, yTop, L, yBase - yTop)
      .stroke()
      .restore();
  }

  function additionalInfo() {
    const y = D.title(Y_ADDITIONAL - 11, 'DADOS ADICIONAIS');
    const h = PAGE.h - M - y;
    const wF = 170;
    D.box(M, y, L - wF, h);
    D.text('INFORMAÇÕES COMPLEMENTARES', M + 2.5, y + 2, L - wF - 5, { tam: 5.2, cor: COLOR.rotulo });
    const txt = [s(addInfo.infAdFisco), s(addInfo.infCpl)].filter(Boolean).join('\n');
    D.text(txt, M + 3, y + 10, L - wF - 6, { tam: 7, h: h - 12 });
    D.box(M + L - wF, y, wF, h);
    D.text('RESERVADO AO FISCO', M + L - wF + 2.5, y + 2, wF - 5, { tam: 5.2, cor: COLOR.rotulo });
  }

  function watermark(yTop: number, yBase: number) {
    const notices: string[] = [];
    if (options.cancelada) notices.push('NF-e CANCELADA');
    if (isHomologation) notices.push('SEM VALOR FISCAL');
    if (!notices.length) return;
    const middle = (yTop + yBase) / 2;
    notices.forEach((t, i) => {
      D.text(t, M, middle - 20 + i * 30 - (notices.length - 1) * 15, L, {
        tam: 26,
        negrito: true,
        al: 'center',
        cor: COLOR.marca,
      });
    });
    if (isHomologation) {
      D.text('Emitida em ambiente de homologação', M, middle + 14 + (notices.length - 1) * 15, L, {
        tam: 10,
        al: 'center',
        cor: '#bdbdbd',
      });
    }
  }

  // ---------- paginação ----------
  // Folha 1: cabeçalho completo e dados adicionais no pé. Demais: cabeçalho curto.
  // As alturas dos cabeçalhos são fixas: o total de folhas sai antes de desenhar.
  const hasDups = asList(o(inf.cobr).dup).length > 0;
  const TITLE_H = 13; // título de bloco (2 de respiro + 11)
  const expectedTop =
    M + 62 + 98 + 2 * H + TITLE_H + 3 * H + (hasDups ? TITLE_H + H : 0) + TITLE_H + 2 * H + TITLE_H + 3 * H + TITLE_H;
  const pageCount = (() => {
    const caps = [Y_ADDITIONAL - 14 - (expectedTop + TABLE_HEADER_H), PAGE.h - M - (M + 98 + TITLE_H + TABLE_HEADER_H)];
    let n = 1,
      used = 0;
    for (const h of heights) {
      if (used + h > caps[n === 1 ? 0 : 1] && used > 0) {
        n++;
        used = 0;
      }
      used += h;
    }
    return n;
  })();

  pdf.addPage();
  const topo1 = fullHeader(pageCount);
  let page = 1;
  let tableTop = topo1;
  let base = Y_ADDITIONAL - 14;
  watermark(tableTop, base);
  let y = tableHeader(tableTop);
  for (let i = 0; i < rows.length; i++) {
    if (y + heights[i] > base && y > tableTop + TABLE_HEADER_H) {
      closeTable(tableTop, y, base);
      if (page === 1) additionalInfo();
      page++;
      pdf.addPage();
      tableTop = shortHeader(page, pageCount);
      base = PAGE.h - M;
      watermark(tableTop, base);
      y = tableHeader(tableTop);
    }
    y = itemRow(y, rows[i], heights[i]);
  }
  closeTable(tableTop, y, base);
  if (page === 1) additionalInfo();

  pdf.end();
  return done;
}
