/**
 * Motivo para NÃO enviar um pedido pago, ou null se pode enviar. Contestação
 * aberta ou estorno já feito com o pedido ativo: enviar seria mandar o
 * produto sem o dinheiro (antes o painel só avisava e deixava despachar).
 */
export function shippingBlockReason(
  order: { payment?: unknown; risk?: unknown; troca?: unknown; cancelRequest?: unknown; nfe?: unknown },
  opts: { nfeProducao?: boolean } = {},
): string | null {
  // Cliente desistiu da compra pelo site: cancelar e devolver, não enviar.
  if ((order.cancelRequest as { at?: string } | undefined)?.at) {
    return 'O cliente pediu para desistir da compra. Não envie: cancele o pedido e devolva o dinheiro.';
  }
  // Peça nova de troca: só sai depois que as peças antigas chegam e são conferidas.
  if ((order.troca as { aguardandoPecas?: boolean } | undefined)?.aguardandoPecas) {
    return 'Peça nova de troca: aguarde as peças antigas chegarem e conclua a troca antes de enviar.';
  }
  const p = (order.payment ?? {}) as { dispute?: { state?: string; chargeId?: string }; refundStatus?: string };
  if ((order.risk as { hold?: boolean } | undefined)?.hold) {
    return 'Pedido marcado como suspeito. Confira os sinais no pedido e libere o envio antes de despachar.';
  }
  // Contestação só da cobrança paga em dobro (o webhook grava o chargeId
  // dela): o pedido segue pago uma vez e pode sair.
  if (p.dispute?.state === 'open' && !p.dispute.chargeId) {
    return 'Este pagamento está em contestação. Não envie até ela ser resolvida na AbacatePay.';
  }
  if (p.refundStatus === 'done') return 'O pagamento deste pedido foi estornado. Não envie: cancele o pedido.';
  // Com a NF-e em produção, a mercadoria só sai acompanhada da nota autorizada
  // (Ajuste SINIEF 07/05). Antes dava para despachar sem nota.
  if (opts.nfeProducao && (order.nfe as { status?: string } | undefined)?.status !== 'autorizada') {
    return 'Emita a nota fiscal antes de enviar: a mercadoria só pode sair com a nota autorizada (quadro Nota fiscal, no pedido).';
  }
  return null;
}
