/**
 * Link do WhatsApp da loja com a mensagem já escrita. Só o número curto do
 * pedido vai no texto: nada de nome, e-mail ou endereço na URL.
 */
export function whatsLink(storeWa: string | null, orderId: string, text: (shortId: string) => string): string | null {
  if (!storeWa) return null;
  const msg = text(orderId.slice(-8).toUpperCase());
  return `${storeWa}${storeWa.includes('?') ? '&' : '?'}text=${encodeURIComponent(msg)}`;
}
