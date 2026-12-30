import { storeWhatsapp } from '@/lib/content/whatsapp';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { maskCep, onlyDigits } from '@/lib/shared/masks';

/**
 * Data da última atualização material dos documentos legais (AAAA-MM-DD).
 *
 * Ao visitante mostramos a data por extenso ("7 de outubro de 2026"); só o
 * ano parecia texto esquecido. A mesma data fica guardada em
 * users/{uid}.lgpdConsent.version no cadastro, para provar a qual texto cada
 * cliente deu o aceite. Atualizar sempre que houver mudança relevante.
 */
export const LEGAL_VERSION = '2026-12-18';

/**
 * Registro da marca mista "Mikma Lençóis" no INPI (classe 24: lençóis e
 * fronhas), concedido em 18/11/2025 e válido até 18/11/2035. Com o registro
 * em vigor a loja pode usar o ® (Lei 9.279/1996). Renovar no último ano.
 */
export const INPI_TRADEMARK = {
  nome: 'Mikma Lençóis',
  processo: '932967086',
  concessao: '2025-11-18',
  vigencia: '2035-11-18',
} as const;
export const TRADEMARK_NOTICE = `${INPI_TRADEMARK.nome}® é marca registrada no INPI (registro nº ${INPI_TRADEMARK.processo}).`;
const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
// Montado à mão a partir da string: new Date('2026-10-07') é meia-noite UTC
// e no fuso do Brasil viraria 6 de outubro.
export const LEGAL_UPDATED_LABEL = (() => {
  const [y, m, d] = LEGAL_VERSION.split('-').map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
})();

/** Documentos que aparecem no menu lateral das páginas legais. */
export const LEGAL_PAGES = [
  { href: '/termos', label: 'Termos de Uso' },
  { href: '/privacidade', label: 'Política de Privacidade' },
  { href: '/politica-de-cookies', label: 'Política de Cookies' },
  { href: '/trocas-e-devolucoes', label: 'Trocas e Devoluções' },
] as const;

export interface StoreIdentity {
  name: string;
  /** Razão social (nome empresarial), quando diferente do nome da loja. */
  legalName: string;
  cnpj: string;
  cityState: string;
  /** Endereço completo; vazio se a loja ainda não preencheu no painel. */
  address: string;
  email: string;
  phone: string;
  whatsappUrl: string;
}

/** 14 dígitos viram 00.000.000/0000-00; outro formato fica como veio. */
function formatCnpj(v: string): string {
  const d = onlyDigits(v);
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : v;
}

/**
 * Dados de identificação do fornecedor (Decreto 7.962/2013, art. 2º: nome
 * empresarial, CNPJ, endereço físico e eletrônico), vindos do painel. A
 * razão social e o CNPJ da nota fiscal completam o que faltar nos dados da
 * loja: antes, com o CNPJ só na aba de nota fiscal, o rodapé saía sem ele.
 */
export function storeIdentity(s: StoreSettings): StoreIdentity {
  const city = s.storeCity?.trim() ?? '';
  const state = s.storeState?.trim() ?? '';
  const cityState = city ? [city, state].filter(Boolean).join('/') : 'Blumenau/SC';

  const street = [s.storeAddress, s.storeNumber]
    .map(v => v?.trim())
    .filter(Boolean)
    .join(', ');
  const address = street
    ? [
        [street, s.storeComplement?.trim()].filter(Boolean).join(', '),
        s.storeNeighborhood?.trim(),
        cityState,
        s.storeCep?.trim() ? `CEP ${maskCep(s.storeCep)}` : '',
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  const name = s.storeName?.trim() || 'Mikma Lençóis';
  const legalName = s.nfeRazaoSocial?.trim() ?? '';
  const cnpj = s.storeCnpj?.trim() || s.nfeCnpj?.trim() || '';
  return {
    name,
    legalName: legalName && legalName.toLocaleLowerCase('pt-BR') !== name.toLocaleLowerCase('pt-BR') ? legalName : '',
    cnpj: cnpj ? formatCnpj(cnpj) : '',
    cityState,
    address,
    email: s.storeEmail?.trim() ?? '',
    phone: s.storePhone?.trim() ?? '',
    // Pelo link colado ou pelo telefone (com o 55); link que não é do WhatsApp não entra.
    whatsappUrl: storeWhatsapp(s) ?? '',
  };
}
