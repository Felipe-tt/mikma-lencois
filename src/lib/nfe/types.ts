import type { NfeEnvironment } from './config';

/** Situação da nota guardada no pedido (`order.nfe` produção, `order.nfeTeste` homologação). */
export type NfeStatus =
  | 'processando'    // enviada, aguardando a SEFAZ (ou sem resposta: o cron consulta)
  | 'autorizada'
  | 'erro'           // rejeitada pela SEFAZ; corrige e emite de novo (mesmo número)
  | 'denegada'
  | 'cancelada'
  | 'inutilizada'    // número inutilizado (rejeitada e pedido cancelado)
  | 'pendente_dados'; // faltam dados; nenhum número foi usado

export interface NfeRecord {
  environment: NfeEnvironment;
  status: NfeStatus;
  attempt: number;
  numero?: number;
  serie?: number;
  chave?: string;
  cNF?: string;
  dhEmi?: string;
  cMunDest?: string;
  nProt?: string;
  mensagem?: string | null;
  requestedAt: string;
  updatedAt: string;
  authorizedAt?: string;
  cancelledAt?: string;
  /** Assinatura do link público da DANFE/XML (o cliente abre sem login). */
  docToken?: string;
  /** Autorizada só pela consulta (resposta do envio se perdeu): sem o XML assinado aqui. */
  xmlPendente?: boolean;
  /** Rejeição 539: o número já é de outra nota. A próxima tentativa pega um número novo e este não se inutiliza. */
  numeroUsado?: boolean;
  /** Já avisou que o número desta nota rejeitada está parado (corrigir ou inutilizar). */
  avisoNumero?: boolean;
  /**
   * Falha passageira: rejeição da SEFAZ (fora, erro não catalogado; o cron
   * reenvia a mesma chave) ou, em pendente_dados, consulta do município do CEP
   * fora do ar (o cron emite de novo).
   */
  passageira?: boolean;
  /** Novas tentativas automáticas já feitas por falha passageira (teto em retentativa.ts). */
  retentativas?: number;
  by?: string;
}
