/**
 * Detalhe técnico de uma recusa do sistema de pagamento, só para o log do
 * servidor. A vendedora vê uma frase simples (escrita em cada rota); aqui
 * fica o motivo real para quem for investigar.
 *
 * O texto vem de fora e pode repetir dados do cliente (a chave PIX é o CPF,
 * por exemplo), e o log do Actions é público: sequências longas de números
 * e e-mails saem mascarados.
 */
export function logErroPagamento(onde: string, status: number, detalhe: string): void {
  const limpo = String(detalhe ?? '')
    .replace(/[^\s@]+@[^\s@]+/g, '[e-mail]')
    .replace(/\d[\d.\-/]{4,}\d/g, '[número]')
    .slice(0, 300);
  console.error(`[${onde}] pagamento recusado`, status, limpo);
}
