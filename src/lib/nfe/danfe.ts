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
export interface DanfeOpcoes {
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
function lista(v: unknown): Obj[] {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(o);
}

function ler(fonte: unknown): { inf: Obj; prot: Obj } {
  if (typeof fonte === 'string') {
    const doc = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '',
      removeNSPrefix: true,
      parseTagValue: false,
      parseAttributeValue: false,
      trimValues: true,
    }).parse(fonte) as Obj;
    const raiz = o(doc.nfeProc ?? doc);
    return { inf: o(o(raiz.NFe).infNFe), prot: o(o(raiz.protNFe).infProt) };
  }
  const f = o(fonte);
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
function fone(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
}
function num(v: string, casas = 2): string {
  const n = Number(v || 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}
function qtd(v: string): string {
  const n = Number(v || 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}
/** "2026-12-10T15:18:08-03:00" para { data: "10/12/2026", hora: "15:18:08" }, sem mexer no fuso. */
function quando(v: string): { data: string; hora: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return { data: '', hora: '' };
  return { data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] ? `${m[4]}:${m[5]}:${m[6]}` : '' };
}
const chaveEspacada = (c: string) => onlyDigits(c).replace(/(\d{4})(?=\d)/g, '$1 ');
const numeroNota = (n: string) =>
  onlyDigits(n)
    .padStart(9, '0')
    .replace(/^(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3');

const MOD_FRETE: Record<string, string> = {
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

const PAG = { w: 595.28, h: 841.89 };
const M = 14;
const L = PAG.w - 2 * M;
const COR = { linha: '#333333', rotulo: '#555555', texto: '#000000', fundo: '#f1f1f1', marca: '#cfcfcf' };
const H = 22; // altura de um campo de uma linha

type Al = 'left' | 'center' | 'right';
interface CampoOp {
  al?: Al;
  tam?: number;
  negrito?: boolean;
  fundo?: boolean;
}

class Desenho {
  constructor(readonly d: PDFKit.PDFDocument) {}

  caixa(x: number, y: number, w: number, h: number, fundo = false) {
    if (fundo) this.d.save().rect(x, y, w, h).fill(COR.fundo).restore();
    this.d.save().lineWidth(0.5).strokeColor(COR.linha).rect(x, y, w, h).stroke().restore();
  }

  texto(
    t: string,
    x: number,
    y: number,
    w: number,
    op: { tam?: number; negrito?: boolean; al?: Al; cor?: string; h?: number } = {},
  ) {
    this.d
      .font(op.negrito ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(op.tam ?? 8)
      .fillColor(op.cor ?? COR.texto)
      .text(t, x, y, {
        width: w,
        align: op.al ?? 'left',
        lineGap: 0.5,
        ...(op.h ? { height: op.h, ellipsis: true } : { lineBreak: true }),
      });
  }

  /** Campo com rótulo pequeno em cima e valor embaixo. */
  campo(x: number, y: number, w: number, rotulo: string, valor: string, op: CampoOp = {}, h = H) {
    this.caixa(x, y, w, h, op.fundo);
    this.texto(rotulo, x + 2.5, y + 2, w - 5, { tam: 5.2, cor: COR.rotulo, h: 7 });
    const tam = op.tam ?? 8.5;
    this.d.font(op.negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam);
    // Encolhe o valor até caber numa linha.
    let t = tam;
    while (t > 5.5 && this.d.fontSize(t).widthOfString(valor) > w - 6) t -= 0.25;
    this.texto(valor, x + 3, y + h - t - 3.5, w - 6, { tam: t, negrito: op.negrito, al: op.al ?? 'left', h: t + 2 });
  }

  /** Linha de campos lado a lado; larguras relativas. */
  linha(y: number, campos: Array<[string, string, number, CampoOp?]>, h = H) {
    const total = campos.reduce((a, c) => a + c[2], 0);
    let x = M;
    campos.forEach(([r, v, peso, op], i) => {
      const w = i === campos.length - 1 ? M + L - x : (L * peso) / total;
      this.campo(x, y, w, r, v, op, h);
      x += w;
    });
    return y + h;
  }

  titulo(y: number, t: string) {
    this.texto(t, M, y + 3, L, { tam: 6.5, negrito: true });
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
const FONTE_ITEM = 6.5;

function itens(inf: Obj) {
  return lista(inf.det).map(det => {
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
      q: qtd(s(p.qCom)),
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

export async function gerarDanfe(fonte: unknown, opcoes: DanfeOpcoes = {}): Promise<Buffer> {
  const { inf, prot } = ler(fonte);
  const ide = o(inf.ide),
    emit = o(inf.emit),
    dest = o(inf.dest);
  const ee = o(emit.enderEmit),
    ed = o(dest.enderDest);
  const tot = o(o(inf.total).ICMSTot),
    transp = o(inf.transp),
    adic = o(inf.infAdic);
  const chave = onlyDigits(s(inf.Id)) || onlyDigits(s(prot.chNFe));
  const homolog = s(ide.tpAmb) === '2';
  const nNF = numeroNota(s(ide.nNF));
  const serie = onlyDigits(s(ide.serie)).padStart(3, '0');
  const emissao = quando(s(ide.dhEmi));
  const saida = quando(s(ide.dhSaiEnt));
  const recebido = quando(s(prot.dhRecbto));
  const linhas = itens(inf);
  const imgLogo = await logo();

  const pdf = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: `DANFE ${nNF}`, Author: s(emit.xNome) },
  });
  const partes: Buffer[] = [];
  pdf.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<Buffer>((res, rej) => {
    pdf.on('end', () => res(Buffer.concat(partes)));
    pdf.on('error', rej);
  });
  const D = new Desenho(pdf);

  // Alturas das linhas de item, para saber quantas folhas vão sair.
  const medir = pdf.font('Helvetica');
  const altItem = (it: Record<string, string>) => {
    medir.fontSize(FONTE_ITEM);
    const hd = medir.heightOfString(it.desc, { width: COLS[1].w - 4, lineGap: 0.5 });
    const hc = medir.heightOfString(it.cod, { width: COLS[0].w - 4, lineGap: 0.5 });
    return Math.max(hd, hc) + 5;
  };
  const alturas = linhas.map(altItem);

  const Y_ADIC = PAG.h - M - 78; // dados adicionais no pé da primeira folha
  const CAB_TAB = 16;

  // ---------- cabeçalho completo (folha 1) ----------
  function canhoto(y: number) {
    const wDir = 110;
    const wEsq = L - wDir;
    D.caixa(M, y, wEsq, 24);
    D.texto(
      `RECEBEMOS DE ${s(emit.xNome).toUpperCase()} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO`,
      M + 3,
      y + 3,
      wEsq - 6,
      { tam: 5.8 },
    );
    D.texto(
      `Emissão: ${emissao.data}   Destinatário: ${s(dest.xNome)}   Valor total: R$ ${num(s(tot.vNF))}`,
      M + 3,
      y + 14,
      wEsq - 6,
      { tam: 6.5, h: 8 },
    );
    D.campo(M, y + 24, 110, 'DATA DE RECEBIMENTO', '', {}, 26);
    D.campo(M + 110, y + 24, wEsq - 110, 'IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', '', {}, 26);
    D.caixa(M + wEsq, y, wDir, 50);
    D.texto('NF-e', M + wEsq, y + 6, wDir, { tam: 13, negrito: true, al: 'center' });
    D.texto(`Nº ${nNF}`, M + wEsq, y + 24, wDir, { tam: 9, negrito: true, al: 'center' });
    D.texto(`Série ${serie}`, M + wEsq, y + 36, wDir, { tam: 8, al: 'center' });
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

  function quadroDanfe(y: number, folha: number, folhas: number, h: number) {
    const wE = 232,
      wM = 104,
      wD = L - wE - wM;
    const xM = M + wE,
      xD = xM + wM;
    // Emitente
    D.caixa(M, y, wE, h);
    let ty = y + 5;
    if (imgLogo) {
      pdf.image(imgLogo, M + (wE - 96) / 2, ty, { fit: [96, 29], align: 'center' });
      ty += 33;
    }
    D.texto(s(emit.xNome).toUpperCase(), M + 4, ty, wE - 8, { tam: 8.5, negrito: true, al: 'center' });
    ty = pdf.y + 2;
    const end1 = `${s(ee.xLgr)}, ${s(ee.nro)}${s(ee.xCpl) ? ` - ${s(ee.xCpl)}` : ''}`;
    const end2 = `${s(ee.xBairro)} - ${s(ee.xMun)}/${s(ee.UF)} - CEP ${cep(s(ee.CEP))}`;
    // E-mail de contato: o do responsável técnico quando é a própria loja.
    const rt = o(inf.infRespTec);
    const email =
      onlyDigits(s(rt.CNPJ)) && onlyDigits(s(rt.CNPJ)) === onlyDigits(s(emit.CNPJ) || s(emit.CNPJCPF))
        ? s(rt.email)
        : '';
    const contato = [s(ee.fone) ? `Fone: ${fone(s(ee.fone))}` : '', email].filter(Boolean).join('  ·  ');
    D.texto(`${end1}\n${end2}${contato ? `\n${contato}` : ''}`, M + 4, ty, wE - 8, { tam: 7, al: 'center' });

    // DANFE
    D.caixa(xM, y, wM, h);
    D.texto('DANFE', xM, y + 5, wM, { tam: 12, negrito: true, al: 'center' });
    D.texto('Documento Auxiliar da\nNota Fiscal Eletrônica', xM + 2, y + 20, wM - 4, { tam: 6.3, al: 'center' });
    D.texto('0 - Entrada\n1 - Saída', xM + 10, y + 42, 50, { tam: 6.8 });
    D.caixa(xM + 66, y + 41, 20, 18);
    D.texto(s(ide.tpNF), xM + 66, y + 45, 20, { tam: 10, negrito: true, al: 'center' });
    D.texto(`Nº ${nNF}`, xM, y + 65, wM, { tam: 8, negrito: true, al: 'center' });
    D.texto(`Série ${serie}`, xM, y + 76, wM, { tam: 7.5, al: 'center' });
    D.texto(`Folha ${folha}/${folhas}`, xM, y + 86, wM, { tam: 7, al: 'center' });

    // Código de barras, chave e consulta
    D.caixa(xD, y, wD, 44);
    if (chave.length === 44) {
      const barras = code128c(chave);
      const larg = wD - 24;
      const mod = larg / barras.length;
      pdf.save().fillColor('#000');
      let x = xD + 12;
      for (const b of barras) {
        if (b === '1') pdf.rect(x, y + 6, mod + 0.01, 32).fill();
        x += mod;
      }
      pdf.restore();
    }
    D.campo(xD, y + 44, wD, 'CHAVE DE ACESSO', chaveEspacada(chave), { al: 'center', negrito: true, tam: 8.2 });
    D.caixa(xD, y + 66, wD, h - 66);
    D.texto(
      'Consulta de autenticidade no portal nacional da NF-e\nwww.nfe.fazenda.gov.br/portal ou no site da SEFAZ autorizadora',
      xD + 4,
      y + 70,
      wD - 8,
      { tam: 6.8, al: 'center' },
    );
    return y + h;
  }

  function cabecalhoCompleto(folhas: number) {
    let y = canhoto(M);
    y = quadroDanfe(y, 1, folhas, 98);
    const protocolo = s(prot.nProt) ? `${s(prot.nProt)}  ${recebido.data} ${recebido.hora}` : '';
    y = D.linha(y, [
      ['NATUREZA DA OPERAÇÃO', s(ide.natOp), 336],
      ['PROTOCOLO DE AUTORIZAÇÃO DE USO', protocolo, 231, { al: 'center' }],
    ]);
    y = D.linha(y, [
      ['INSCRIÇÃO ESTADUAL', s(emit.IE), 1],
      ['INSC. ESTADUAL DO SUBST. TRIBUTÁRIO', s(emit.IEST), 1],
      ['CNPJ', doc(s(emit.CNPJ) || s(emit.CPF)), 1],
      ['REGIME TRIBUTÁRIO', CRT[s(emit.CRT)] ?? s(emit.CRT), 1],
    ]);

    y = D.titulo(y + 2, 'DESTINATÁRIO / REMETENTE');
    y = D.linha(y, [
      ['NOME / RAZÃO SOCIAL', s(dest.xNome), 5],
      ['CNPJ / CPF', doc(s(dest.CNPJ) || s(dest.CPF) || s(dest.idEstrangeiro)), 1.6],
      ['DATA DA EMISSÃO', emissao.data, 1.1, { al: 'center' }],
    ]);
    y = D.linha(y, [
      ['ENDEREÇO', `${s(ed.xLgr)}, ${s(ed.nro)}${s(ed.xCpl) ? ` - ${s(ed.xCpl)}` : ''}`, 3.4],
      ['BAIRRO / DISTRITO', s(ed.xBairro), 1.6],
      ['CEP', cep(s(ed.CEP)), 1, { al: 'center' }],
      ['DATA DA SAÍDA', saida.data, 1.1, { al: 'center' }],
    ]);
    y = D.linha(y, [
      ['MUNICÍPIO', s(ed.xMun), 2.6],
      ['UF', s(ed.UF), 0.5, { al: 'center' }],
      ['TELEFONE', fone(s(ed.fone)), 1.5],
      ['INSCRIÇÃO ESTADUAL', s(dest.IE), 1.5],
      ['HORA DA SAÍDA', saida.hora, 1.1, { al: 'center' }],
    ]);

    const dups = lista(o(inf.cobr).dup);
    if (dups.length) {
      y = D.titulo(y + 2, 'FATURA / DUPLICATAS');
      const w = L / Math.min(dups.length, 6);
      dups.slice(0, 6).forEach((dp, i) => {
        D.campo(M + i * w, y, w, `Nº ${s(dp.nDup)}  VENC. ${quando(s(dp.dVenc)).data}`, `R$ ${num(s(dp.vDup))}`);
      });
      y += H;
    }

    y = D.titulo(y + 2, 'CÁLCULO DO IMPOSTO');
    y = D.linha(y, [
      ['BASE DE CÁLC. DO ICMS', num(s(tot.vBC)), 1, { al: 'right' }],
      ['VALOR DO ICMS', num(s(tot.vICMS)), 1, { al: 'right' }],
      ['BASE DE CÁLC. ICMS ST', num(s(tot.vBCST)), 1, { al: 'right' }],
      ['VALOR DO ICMS ST', num(s(tot.vST)), 1, { al: 'right' }],
      ['V. APROX. DOS TRIBUTOS', num(s(tot.vTotTrib)), 1, { al: 'right' }],
      ['VALOR TOTAL DOS PRODUTOS', num(s(tot.vProd)), 1.3, { al: 'right', negrito: true }],
    ]);
    y = D.linha(y, [
      ['VALOR DO FRETE', num(s(tot.vFrete)), 1, { al: 'right' }],
      ['VALOR DO SEGURO', num(s(tot.vSeg)), 1, { al: 'right' }],
      ['DESCONTO', num(s(tot.vDesc)), 1, { al: 'right' }],
      ['OUTRAS DESPESAS', num(s(tot.vOutro)), 1, { al: 'right' }],
      ['VALOR DO IPI', num(s(tot.vIPI)), 1, { al: 'right' }],
      ['VALOR TOTAL DA NOTA', num(s(tot.vNF)), 1.3, { al: 'right', negrito: true, fundo: true }],
    ]);

    const tr = o(transp.transporta),
      vol = o(lista(transp.vol)[0]),
      veic = o(transp.veicTransp);
    y = D.titulo(y + 2, 'TRANSPORTADOR / VOLUMES TRANSPORTADOS');
    y = D.linha(y, [
      ['NOME / RAZÃO SOCIAL', s(tr.xNome), 3],
      ['FRETE POR CONTA', MOD_FRETE[s(transp.modFrete)] ?? s(transp.modFrete), 1.5],
      ['CÓDIGO ANTT', s(veic.RNTC), 1],
      ['PLACA DO VEÍCULO', s(veic.placa), 1],
      ['UF', s(veic.UF), 0.45, { al: 'center' }],
      ['CNPJ / CPF', doc(s(tr.CNPJ) || s(tr.CPF)), 1.6],
    ]);
    y = D.linha(y, [
      ['ENDEREÇO', s(tr.xEnder), 3],
      ['MUNICÍPIO', s(tr.xMun), 2.5],
      ['UF', s(tr.UF), 0.45, { al: 'center' }],
      ['INSCRIÇÃO ESTADUAL', s(tr.IE), 1.6],
    ]);
    y = D.linha(y, [
      ['QUANTIDADE', s(vol.qVol), 1, { al: 'right' }],
      ['ESPÉCIE', s(vol.esp), 1.4],
      ['MARCA', s(vol.marca), 1.4],
      ['NUMERAÇÃO', s(vol.nVol), 1.4],
      ['PESO BRUTO', s(vol.pesoB) ? num(s(vol.pesoB), 3) : '', 1.1, { al: 'right' }],
      ['PESO LÍQUIDO', s(vol.pesoL) ? num(s(vol.pesoL), 3) : '', 1.1, { al: 'right' }],
    ]);
    return D.titulo(y + 2, 'DADOS DOS PRODUTOS / SERVIÇOS');
  }

  // ---------- cabeçalho curto (folhas seguintes) ----------
  function cabecalhoCurto(folha: number, folhas: number) {
    const y = quadroDanfe(M, folha, folhas, 98);
    return D.titulo(y + 2, 'DADOS DOS PRODUTOS / SERVIÇOS (CONTINUAÇÃO)');
  }

  function cabecalhoTabela(y: number) {
    let x = M;
    for (const c of COLS) {
      D.caixa(x, y, c.w, CAB_TAB, true);
      D.texto(c.r, x + 1.5, y + 4, c.w - 3, { tam: 5.2, negrito: true, al: 'center', cor: COR.rotulo, h: 10 });
      x += c.w;
    }
    return y + CAB_TAB;
  }

  function linhaItem(y: number, it: Record<string, string>, h: number) {
    let x = M;
    for (const c of COLS) {
      pdf
        .save()
        .lineWidth(0.5)
        .strokeColor(COR.linha)
        .moveTo(x, y)
        .lineTo(x, y + h)
        .stroke()
        .restore();
      const t = it[c.k] ?? '';
      if (c.k === 'cod' || c.k === 'desc') {
        D.texto(t, x + 2, y + 2.5, c.w - 4, { tam: FONTE_ITEM });
      } else {
        D.texto(t, x + 1.5, y + 2.5, c.w - 3, { tam: FONTE_ITEM, al: c.al, h: FONTE_ITEM + 2 });
      }
      x += c.w;
    }
    pdf
      .save()
      .lineWidth(0.5)
      .strokeColor(COR.linha)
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

  function fecharTabela(yTopo: number, yFim: number, yBase: number) {
    // Prolonga as colunas até o fim da área de itens e fecha a caixa.
    let x = M;
    pdf.save().lineWidth(0.5).strokeColor(COR.linha);
    for (const c of COLS) {
      pdf.moveTo(x, yFim).lineTo(x, yBase).stroke();
      x += c.w;
    }
    pdf
      .moveTo(M + L, yFim)
      .lineTo(M + L, yBase)
      .stroke();
    pdf
      .rect(M, yTopo, L, yBase - yTopo)
      .stroke()
      .restore();
  }

  function adicionais() {
    const y = D.titulo(Y_ADIC - 11, 'DADOS ADICIONAIS');
    const h = PAG.h - M - y;
    const wF = 170;
    D.caixa(M, y, L - wF, h);
    D.texto('INFORMAÇÕES COMPLEMENTARES', M + 2.5, y + 2, L - wF - 5, { tam: 5.2, cor: COR.rotulo });
    const txt = [s(adic.infAdFisco), s(adic.infCpl)].filter(Boolean).join('\n');
    D.texto(txt, M + 3, y + 10, L - wF - 6, { tam: 7, h: h - 12 });
    D.caixa(M + L - wF, y, wF, h);
    D.texto('RESERVADO AO FISCO', M + L - wF + 2.5, y + 2, wF - 5, { tam: 5.2, cor: COR.rotulo });
  }

  function marcaDagua(yTopo: number, yBase: number) {
    const avisos: string[] = [];
    if (opcoes.cancelada) avisos.push('NF-e CANCELADA');
    if (homolog) avisos.push('SEM VALOR FISCAL');
    if (!avisos.length) return;
    const meio = (yTopo + yBase) / 2;
    avisos.forEach((t, i) => {
      D.texto(t, M, meio - 20 + i * 30 - (avisos.length - 1) * 15, L, {
        tam: 26,
        negrito: true,
        al: 'center',
        cor: COR.marca,
      });
    });
    if (homolog) {
      D.texto('Emitida em ambiente de homologação', M, meio + 14 + (avisos.length - 1) * 15, L, {
        tam: 10,
        al: 'center',
        cor: '#bdbdbd',
      });
    }
  }

  // ---------- paginação ----------
  // Folha 1: cabeçalho completo e dados adicionais no pé. Demais: cabeçalho curto.
  // As alturas dos cabeçalhos são fixas: o total de folhas sai antes de desenhar.
  const temDups = lista(o(inf.cobr).dup).length > 0;
  const TIT = 13; // título de bloco (2 de respiro + 11)
  const topoPrevisto = M + 62 + 98 + 2 * H + TIT + 3 * H + (temDups ? TIT + H : 0) + TIT + 2 * H + TIT + 3 * H + TIT;
  const folhas = (() => {
    const caps = [Y_ADIC - 14 - (topoPrevisto + CAB_TAB), PAG.h - M - (M + 98 + TIT + CAB_TAB)];
    let n = 1,
      usado = 0;
    for (const h of alturas) {
      if (usado + h > caps[n === 1 ? 0 : 1] && usado > 0) {
        n++;
        usado = 0;
      }
      usado += h;
    }
    return n;
  })();

  pdf.addPage();
  const topo1 = cabecalhoCompleto(folhas);
  let folha = 1;
  let topoTab = topo1;
  let base = Y_ADIC - 14;
  marcaDagua(topoTab, base);
  let y = cabecalhoTabela(topoTab);
  for (let i = 0; i < linhas.length; i++) {
    if (y + alturas[i] > base && y > topoTab + CAB_TAB) {
      fecharTabela(topoTab, y, base);
      if (folha === 1) adicionais();
      folha++;
      pdf.addPage();
      topoTab = cabecalhoCurto(folha, folhas);
      base = PAG.h - M;
      marcaDagua(topoTab, base);
      y = cabecalhoTabela(topoTab);
    }
    y = linhaItem(y, linhas[i], alturas[i]);
  }
  fecharTabela(topoTab, y, base);
  if (folha === 1) adicionais();

  pdf.end();
  return fim;
}
