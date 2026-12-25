import { onlyDigits } from '@/lib/shared/masks';
/**
 * Configuração fiscal da NF-e, editável no painel (settings/store). Os
 * padrões são os de uma ME/EPP do Simples Nacional de SC vendendo roupa de
 * cama de malha para consumidor final pela internet. Confirme com a
 * contabilidade. O endereço do emitente vem dos dados da loja.
 */
export type NfeEnvironment = 'producao' | 'homologacao';

export interface NfeConfig {
  autoEmit: boolean;
  environment: NfeEnvironment;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  ie: string;
  crt: number; // 1 = Simples Nacional, 4 = MEI (os únicos que o site emite)
  serie: number;
  proximoNumero: number;
  ufEmitente: string;
  codMunicipio: string; // IBGE do município do emitente
  municipio: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cep: string;
  telefone: string;
  /** E-mail do responsável técnico (infRespTec): sempre o contato da Mikma. */
  respTecEmail: string;
  ncm: string;
  csosn: string;
  pisCofinsCst: string;
  origem: string;
  cfopInterno: string;
  cfopInterestadual: string;
  naturezaOperacao: string;
  infoAdicional: string;
  /** Nota de devolução (entrada das peças que o cliente devolveu). */
  devCfopInterno: string;
  devCfopInterestadual: string;
  devCsosn: string;
  devNaturezaOperacao: string;
  /**
   * Reforma tributária, Simples Nacional sem regime regular (NT 2026.005):
   * notas emitidas a partir de `rtcInicio` (AAAA-MM-DD) levam o código de
   * atividade (cAtivSN) e o IBS/CBS do Simples (grupo gTribSN).
   */
  rtcInicio: string;
  rtcCst: string;
  rtcClassTrib: string;
  cAtivSN: string;
  /** Alíquotas efetivas do Simples (%), da contabilidade; null = não informada. */
  pIBSSN: number | null;
  pCBSSN: number | null;
  /** Lei 12.741: tributos aproximados (% do valor); null = não informa na nota. */
  tributosAprox: number | null;
}

export const NFE_DEFAULTS = {
  autoEmit: false,
  environment: 'homologacao' as NfeEnvironment,
  cnpj: '05338341000195',
  respTecEmail: 'contato@mikma.com.br',
  crt: 1,
  serie: 1,
  proximoNumero: 1,
  ufEmitente: 'SC',
  // Blumenau (SC).
  codMunicipio: '4202404',
  // 6302.10.00: roupas de cama de malha.
  ncm: '63021000',
  // Simples Nacional sem permissão de crédito.
  csosn: '102',
  pisCofinsCst: '49',
  origem: '0',
  // Produção própria, para consumidor final: 5101 em SC, 6107 (não
  // contribuinte) para outros estados.
  cfopInterno: '5101',
  cfopInterestadual: '6107',
  naturezaOperacao: 'Venda de mercadoria',
  // Devolução de venda: entrada das peças, referenciando a nota da venda.
  devCfopInterno: '1201',
  devCfopInterestadual: '2201',
  devCsosn: '900',
  devNaturezaOperacao: 'Devolução de venda',
  infoAdicional:
    'Documento emitido por ME ou EPP optante pelo Simples Nacional. Não gera direito a crédito fiscal de IPI.',
  // Obrigação do IBS/CBS na NF-e do Simples: 01/03/2027 (Ato Conjunto
  // RFB/CGIBS nº 7/2026). Confirme com a contabilidade.
  rtcInicio: '2027-03-01',
  // Tributação integral (CST 000, cClassTrib 000001); revenda ou venda de
  // mercadoria industrializada pelo contribuinte (Anexo I): cAtivSN 01.
  rtcCst: '000',
  rtcClassTrib: '000001',
  cAtivSN: '01',
};

/** Códigos de atividade do Simples Nacional aceitos no cAtivSN (NT 2026.005). */
export const SIMPLES_ACTIVITY_CODES = ['01', '02', '03', '04', '90'];

type SettingsLike = Record<string, unknown>;

const str = (v: unknown, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const int = (v: unknown, fallback: number) => {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};
/** Percentual com até 4 casas ("2,5" ou 2.5); vazio ou inválido = null. */
export function percent(v: unknown): number | null {
  let s = typeof v === 'string' ? v.trim().replace(',', '.') : '';
  if (typeof v === 'number') s = String(v);
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(s)) return null;
  const n = Number(s);
  return n < 100 ? n : null;
}
const digitsOf = (v: unknown, size: number, fallback: string) => {
  const d = onlyDigits(str(v));
  return d.length === size ? d : fallback;
};
const isoDate = (v: unknown, fallback: string) => {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : fallback;
};

/** Lê a configuração das settings, caindo no padrão campo a campo. */
export function nfeConfigFrom(s: SettingsLike): NfeConfig {
  const d = NFE_DEFAULTS;
  return {
    autoEmit: s.nfeAutoEmit === true,
    environment: s.nfeEnvironment === 'producao' ? 'producao' : 'homologacao',
    cnpj: onlyDigits(str(s.nfeCnpj, str(s.storeCnpj, d.cnpj))),
    razaoSocial: str(s.nfeRazaoSocial, str(s.storeName)),
    nomeFantasia: str(s.storeName),
    ie: onlyDigits(str(s.nfeIe)),
    crt: int(s.nfeCrt, d.crt),
    serie: int(s.nfeSerie, d.serie),
    proximoNumero: int(s.nfeProximoNumero, d.proximoNumero),
    ufEmitente: str(s.storeState, d.ufEmitente).toUpperCase(),
    codMunicipio: onlyDigits(str(s.nfeCodMunicipio, d.codMunicipio)),
    municipio: str(s.storeCity, 'Blumenau'),
    logradouro: str(s.storeAddress),
    numero: str(s.storeNumber, 'S/N'),
    complemento: str(s.storeComplement),
    bairro: str(s.storeNeighborhood),
    cep: onlyDigits(str(s.storeCep)),
    telefone: onlyDigits(str(s.storePhone)),
    respTecEmail: d.respTecEmail,
    ncm: onlyDigits(str(s.nfeNcm, d.ncm)),
    csosn: str(s.nfeCsosn, d.csosn),
    pisCofinsCst: str(s.nfePisCofinsCst, d.pisCofinsCst),
    origem: str(s.nfeOrigem, d.origem),
    cfopInterno: str(s.nfeCfopInterno, d.cfopInterno),
    cfopInterestadual: str(s.nfeCfopInterestadual, d.cfopInterestadual),
    naturezaOperacao: str(s.nfeNaturezaOperacao, d.naturezaOperacao),
    infoAdicional: str(s.nfeInfoAdicional, d.infoAdicional),
    devCfopInterno: onlyDigits(str(s.nfeDevCfopInterno, d.devCfopInterno)),
    devCfopInterestadual: onlyDigits(str(s.nfeDevCfopInterestadual, d.devCfopInterestadual)),
    devCsosn: onlyDigits(str(s.nfeDevCsosn, d.devCsosn)),
    devNaturezaOperacao: str(s.nfeDevNaturezaOperacao, d.devNaturezaOperacao),
    rtcInicio: isoDate(s.nfeRtcInicio, d.rtcInicio),
    rtcCst: digitsOf(s.nfeRtcCst, 3, d.rtcCst),
    rtcClassTrib: digitsOf(s.nfeRtcClassTrib, 6, d.rtcClassTrib),
    cAtivSN: SIMPLES_ACTIVITY_CODES.includes(str(s.nfeCAtivSN)) ? str(s.nfeCAtivSN) : d.cAtivSN,
    pIBSSN: percent(s.nfePIBSSN),
    pCBSSN: percent(s.nfePCBSSN),
    tributosAprox: percent(s.nfeTributosAprox),
  };
}
