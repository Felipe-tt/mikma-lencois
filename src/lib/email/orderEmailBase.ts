// Base dos e-mails de pedido: formato do e-mail, QR do PIX e link do pedido.
import type { EmailAttachment } from '@/lib/email/send';
import type { Order } from '@/types';

import { BASE_URL, type EmailMoney } from './layout';

export interface EmailPayload {
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

export const PIX_QR_CID = 'pix-qrcode';

/** QR do PIX ("data:image/png;base64,…" da AbacatePay) como imagem embutida no e-mail. */
export function pixQrAttachment(dataUrl?: string | null): EmailAttachment | null {
  const m = /^data:image\/(png|jpe?g|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl?.trim() ?? '');
  if (!m) return null;
  const content = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (!content.length) return null;
  const type = m[1] === 'jpg' ? 'jpeg' : m[1];
  return { filename: `qrcode-pix.${m[1]}`, content, contentType: `image/${type}`, contentId: PIX_QR_CID };
}

// Pedido como vem do Firestore: além do tipo Order, carrega os valores
// separados (frete, descontos) que fecham a conta do e-mail.
export type OrderDoc = Order & EmailMoney;

export function orderUrl(order: Pick<Order, 'id'>) {
  return `${BASE_URL}/pedidos/${order.id}`;
}
