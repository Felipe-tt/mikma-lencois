import { describe, expect, it } from 'vitest';

import { generateDanfe } from './danfe';

const ACCESS_KEY = '42261212345678000190550010000000011000000019';

function item(n: number, xProd = 'Jogo de Lençol Casal Malha') {
  return {
    nItem: String(n),
    prod: {
      cProd: `PROD${n}`,
      xProd,
      NCM: '63021000',
      CFOP: '5102',
      uCom: 'UN',
      qCom: '1',
      vUnCom: '99.90',
      vProd: '99.90',
    },
    imposto: { ICMS: { ICMSSN102: { orig: '0', CSOSN: '102' } } },
  };
}

function invoice(itemCount: number, tpAmb = '2') {
  return {
    NFe: {
      infNFe: {
        Id: `NFe${ACCESS_KEY}`,
        ide: {
          natOp: 'Venda de mercadoria',
          serie: '1',
          nNF: '1',
          dhEmi: '2026-12-10T15:18:08-03:00',
          dhSaiEnt: '2026-12-10T15:18:08-03:00',
          tpNF: '1',
          tpAmb,
        },
        emit: {
          CNPJ: '12345678000190',
          xNome: 'Loja Exemplo LTDA',
          IE: '123456789',
          CRT: '1',
          enderEmit: {
            xLgr: 'Rua Um',
            nro: '10',
            xBairro: 'Centro',
            xMun: 'Blumenau',
            UF: 'SC',
            CEP: '89000000',
            fone: '4733330000',
          },
        },
        dest: {
          CPF: '00000000191',
          xNome: 'Cliente Exemplo',
          enderDest: {
            xLgr: 'Rua Dois',
            nro: '20',
            xBairro: 'Velha',
            xMun: 'Blumenau',
            UF: 'SC',
            CEP: '89000001',
            fone: '47999990000',
          },
        },
        det: Array.from({ length: itemCount }, (_, i) => item(i + 1)),
        total: {
          ICMSTot: {
            vBC: '0.00',
            vICMS: '0.00',
            vProd: (99.9 * itemCount).toFixed(2),
            vNF: (99.9 * itemCount).toFixed(2),
          },
        },
        transp: { modFrete: '9' },
        infAdic: { infCpl: 'Documento emitido por ME ou EPP optante pelo Simples Nacional.' },
      },
    },
    protNFe: {
      infProt: { chNFe: ACCESS_KEY, nProt: '342260000000001', dhRecbto: '2026-12-10T15:18:15-03:00', cStat: '100' },
    },
  };
}

function toXml(n: ReturnType<typeof invoice>): string {
  const tag = (k: string, v: unknown): string => {
    if (Array.isArray(v)) return v.map(x => tag(k, x)).join('');
    if (v && typeof v === 'object') {
      const { nItem, ...rest } = v as Record<string, unknown>;
      const attr = nItem ? ` nItem="${nItem}"` : '';
      return `<${k}${attr}>${Object.entries(rest)
        .map(([kk, vv]) => tag(kk, vv))
        .join('')}</${k}>`;
    }
    return `<${k}>${String(v)}</${k}>`;
  };
  const { Id, ...inf } = n.NFe.infNFe;
  const body = Object.entries(inf)
    .map(([k, v]) => tag(k, v))
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe versao="4.00" Id="${Id}">${body}</infNFe></NFe>${tag('protNFe', n.protNFe)}</nfeProc>`;
}

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('generateDanfe', () => {
  it('gera um PDF de uma folha a partir do objeto da nota', async () => {
    const pdf = await generateDanfe(invoice(1));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.subarray(-1024).toString('latin1')).toContain('%%EOF');
    expect(pageCount(pdf)).toBe(1);
  });

  it('lê o XML autorizado (nfeProc) do mesmo jeito', async () => {
    const pdf = await generateDanfe(toXml(invoice(1)));
    expect(pageCount(pdf)).toBe(1);
  });

  it('muitos itens viram mais folhas', async () => {
    const pdf = await generateDanfe(invoice(60, '1'), { cancelada: true });
    expect(pageCount(pdf)).toBeGreaterThan(1);
  });

  it('não quebra com campos faltando', async () => {
    const n = invoice(1);
    delete (n.NFe.infNFe as Record<string, unknown>).transp;
    delete (n.NFe.infNFe as Record<string, unknown>).infAdic;
    const pdf = await generateDanfe({ NFe: n.NFe });
    expect(pageCount(pdf)).toBe(1);
  });
});
