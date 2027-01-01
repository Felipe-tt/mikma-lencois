import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { retryClosingEmails } from '@/lib/email/cancelledEmail';
import { notifyRestockRequests } from '@/lib/inventory/restockRequests';
import { retryOrderEmails } from '@/lib/orders/orderEmail.server';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { confirmPendingReturns } from '@/lib/returns/notifyCustomer';
import { checkRecentPixRefunds } from '@/lib/returns/pixRefundCheck';

// Avisa quem pediu "avise-me quando chegar" das variações que voltaram ao
// estoque, manda o aviso de troca que falhou e confere os PIX de devolução.
// De hora em hora.
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  // Uma falha nos avisos de reposição (leitura do estoque, por exemplo) não
  // pode pular a confirmação de troca, que a lei pede: cada parte roda à parte.
  const result = await notifyRestockRequests().catch(err => {
    console.error('[cron] avisos de reposição', err);
    return null;
  });
  // Aproveita a rodada: confirmação de troca que não saiu na hora.
  const trocas = await confirmPendingReturns().catch(err => {
    console.error('[cron] confirmação de trocas', err);
    return { enviados: 0, erros: 1 };
  });
  // PIX de devolução que o banco recusou depois de enviado.
  const estornos = await checkRecentPixRefunds().catch(err => {
    console.error('[cron] PIX das devoluções', err);
    return null;
  });
  // E-mail de pedido (confirmação, rastreio…) que não saiu na hora.
  const emails = await retryOrderEmails().catch(err => {
    console.error('[cron] e-mails de pedido', err);
    return null;
  });
  // Cancelamento e dinheiro devolvido que não saíram na hora.
  const fechados = await retryClosingEmails().catch(err => {
    console.error('[cron] e-mails de cancelamento', err);
    return null;
  });
  if (!result) return NextResponse.json({ ok: false, trocas }, { status: 500 });
  return NextResponse.json({ ok: true, ...result, trocas, estornos, emails, fechados });
}
