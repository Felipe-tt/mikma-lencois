import PDFDocument from 'pdfkit';

import { onlyDigits } from '@/lib/shared/masks';

import { code128c } from './code128';
import {
  COLOR,
  COLS,
  CRT,
  Drawing,
  H,
  ITEM_FONT_SIZE,
  L,
  M,
  PAGE,
  SHIPPING_MODE,
  asList,
  cep,
  doc,
  invoiceNumber,
  logo,
  num,
  o,
  parseItems,
  phoneLabel,
  readNfe,
  s,
  spacedKey,
  splitDateTime,
} from './danfeParts';

/**
 * DANFE retrato (MOC, Anexo II) desenhada aqui mesmo, com pdfkit.
 * Datas e horas saem como estão no XML (hora local do emissor), nunca
 * convertidas pelo fuso do servidor.
 */

export interface DanfeOptions {
  cancelada?: boolean;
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
