import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { getUserSnap } from '@/lib/auth/repository.server';
import { CONTACT_EMAIL, shortOrderId, type EmailItem } from '@/lib/email/layout';
import { buildCancelled, buildPaymentReminder } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminAuth } from '@/lib/firebase/admin';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { latePaymentWaiting } from '@/lib/orders/latePayment';
import { paymentWindowLabel, paymentWindowMs } from '@/lib/orders/paymentWindow';
import { paidReplacement } from '@/lib/orders/replacedOrder';
import { claimCancellationWarning, cancelUnpaidOrder, listUnpaidOrders } from '@/lib/orders/repository.server';
import { syncOrderPayment } from '@/lib/orders/syncPayment';
import { archiveOrderProduct } from '@/lib/payments/abacatepayApi';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { logInfo } from '@/lib/platform/log';

// ── Timings ────────────────────────────────────────────────────────────────────
// Sem pagamento até o prazo do pedido (lib/orders/paymentWindow.ts): cancela e
// manda o e-mail. Nas últimas 24h antes disso, manda o lembrete.
const WARN_BEFORE_MS = 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  const now = Date.now();

  const results = { warned: 0, cancelled: 0, expired: 0, replaced: 0, errors: 0 };

  // ── Busca todos os pedidos ainda pending_payment ───────────────────────────
  // payment_expired também: o PIX dura 15 min e o webhook transparent.expired
  // muda o pedido pra payment_expired, então sem isso quase nenhum pedido
  // não pago chegava a ser cancelado (ficava parado pra sempre, apesar do
  // e-mail prometer cancelamento em 48h).
  const snap = await listUnpaidOrders();

  for (const doc of snap.docs) {
    const order = doc.data();
    const orderId = doc.id;
    const createdAt: Date = order.createdAt?.toDate?.() ?? new Date(order.createdAt);
    let status = order.status as string;
    const windowMs = paymentWindowMs(order);
    const lateRefunded = !!(order.payment as { lateCaptureTxId?: string } | undefined)?.lateCaptureTxId;
    const cancelCutoff = new Date(now - windowMs);
    const warnCutoff = new Date(now - windowMs + WARN_BEFORE_MS);

    try {
      // ── Confere na AbacatePay o PIX que já passou do vencimento ────────
      // A v2 não manda mais evento de expiração: sem isto o estoque ficava
      // reservado até o cancelamento de 48h. Pago? confirma. Vencido? expira
      // (libera a reserva). Erro de consulta: segue o fluxo normal.
      const pay = (order.payment ?? {}) as {
        method?: string;
        txId?: string;
        checkoutId?: string;
        expiresAt?: { toDate?: () => Date } | string;
      };
      const exp = typeof pay.expiresAt === 'string' ? new Date(pay.expiresAt) : pay.expiresAt?.toDate?.();
      const pixDue = !!exp && exp.getTime() < now - 60_000;
      // Cartão: antes de cancelar, confere se a cobrança não foi aprovada com
      // o webhook perdido (sem isso o cron cancelava um pedido já cobrado).
      const cardDue = pay.method === 'card' && !!(pay.txId || pay.checkoutId) && createdAt < cancelCutoff;
      if (order.status === 'pending_payment' && (pixDue || cardDue)) {
        const synced = await syncOrderPayment(orderId);
        if (synced === 'paid') continue;
        if (synced === 'expired') {
          results.expired++;
          status = 'payment_expired';
        }
        // Consulta falhou: não cancela às cegas um pedido com cobrança de
        // cartão; tenta de novo na próxima rodada (até 7 dias).
        if (synced === 'error' && cardDue && createdAt.getTime() > now - 7 * 24 * 60 * 60 * 1000) {
          results.errors++;
          continue;
        }
      }

      // Pagou depois do vencimento: a loja decide. Sem isto, quem pagou recebia
      // o lembrete e, em 48h, "O pagamento não foi feito".
      if (latePaymentWaiting(order.payment)) continue;

      // Menos de 24h: nada a fazer (o e-mail de PIX expirado já avisou).
      // Entre 24h e 48h, só o lembrete, uma vez.
      const dueCancel = createdAt < cancelCutoff;
      const dueWarn = !dueCancel && !lateRefunded && createdAt < warnCutoff && !order.cancellationWarningSentAt;
      if (!dueCancel && !dueWarn) continue;

      // Cliente refez a compra e pagou o pedido novo: este sai sem e-mail.
      // Com o PIX vencido, cancela já; ainda pagável (PIX novo, cartão),
      // só não manda o lembrete e cancela em 48h, também sem e-mail.
      const replacedBy = typeof order.replacedBy === 'string' ? order.replacedBy : await paidReplacement(order);
      if (replacedBy && !order.replacedBy) await doc.ref.update({ replacedBy });
      if (replacedBy && !dueCancel && status !== 'payment_expired') continue;

      // ── Busca e-mail do cliente ─────────────────────────────────────────
      let customerEmail: string | undefined;
      let customerName = 'Cliente';

      const userSnap = await getUserSnap(order.userId as string);
      const userData = userSnap.data() ?? {};
      customerEmail = userData.email as string | undefined;
      customerName = (userData.name ?? userData.displayName ?? 'Cliente') as string;

      if (!customerEmail) {
        try {
          const authUser = await adminAuth.getUser(order.userId as string);
          customerEmail = authUser.email;
        } catch {
          // sem email, pula
        }
      }

      // ── CANCELAR: pedido criado há mais de 48h (ou refeito e pago) ──────
      if (dueCancel || replacedBy) {
        const nowIso = new Date().toISOString();

        // Usa transação para reler o status no momento da escrita: o
        // snapshot do início do cron (linha ~107) pode estar desatualizado
        // se o webhook de pagamento confirmou esse pedido enquanto o loop
        // processava outros pedidos antes deste (cada iteração faz fetch
        // de usuário + envio de e-mail, então a janela entre ler e
        // escrever não é instantânea). Sem reler dentro da transação, um
        // pedido pago no meio dessa janela seria marcado 'cancelled' por
        // cima do 'paid', e reserved seria decrementado duas vezes
        // (uma em confirmOrder no webhook, outra aqui).
        // Só pending_payment ainda tem reserva ativa; payment_expired já teve
        // a reserva liberada pelo webhook transparent.expired.
        let cancelNote = `Cancelado automaticamente por falta de pagamento após ${order.troca ? '7 dias' : '48h'}`;
        if (replacedBy) {
          cancelNote = `Cancelado: o cliente refez a compra no pedido #${shortOrderId(replacedBy)}, já pago`;
        } else if (lateRefunded) {
          cancelNote = 'Cancelado: o pagamento chegou depois do vencimento e foi devolvido';
        }
        const cancelResult = await cancelUnpaidOrder(orderId, nowIso, cancelNote);

        if (!cancelResult) {
          // Pedido já tinha saído de pending_payment (provavelmente pago
          // pelo webhook), pula o e-mail de cancelamento e a liberação
          // de estoque, que já foram tratados em outro lugar.
          continue;
        }
        if (cancelResult === 'release') revalidateOrderStock(order.items);

        await releaseCouponUse(order.couponCode as string | undefined, order.userId as string | undefined);
        // Página de pagamento do cartão: o produto de uso único do pedido sai
        // do catálogo da AbacatePay (best-effort; se falhar, só fica lá).
        await archiveOrderProduct(order.payment);

        results.cancelled++;
        if (replacedBy) results.replaced++;

        // E-mail de cancelamento (não para quem já comprou de novo)
        if (customerEmail && !replacedBy && !lateRefunded) {
          const payload = buildCancelled(
            {
              id: orderId,
              items: (order.items ?? []) as EmailItem[],
              totalCents: order.totalCents as number,
              productsCents: order.productsCents as number | undefined,
              shippingCents: order.shippingCents as number | undefined,
              pixDiscountCents: order.pixDiscountCents as number | undefined,
              couponDiscountCents: order.couponDiscountCents as number | undefined,
              discountCents: order.discountCents as number | undefined,
              couponCode: order.couponCode as string | undefined,
              payment: order.payment as { method?: string; cardFeeCents?: number } | undefined,
            },
            customerName.split(' ')[0] || 'cliente',
            {
              refund: false,
              reason: `O pagamento não foi feito em ${paymentWindowLabel(order)}, então os itens voltaram para a loja.${order.troca ? ' Se ainda quiser a peça nova da troca, é só responder este e-mail.' : ''}`,
            },
            // Aviso para guardar: 7 dias, como os outros e-mails do pedido.
            guestOrderLink(orderId, order.userId as string, userData, GUEST_EMAIL_LINK_TTL_MS),
          );
          await sendEmail({
            to: customerEmail,
            subject: payload.subject,
            text: payload.text,
            html: payload.html,
            from: 'noreply',
            replyTo: CONTACT_EMAIL,
          }).catch(() => {});
        }

        continue; // já cancelou, não precisa checar o aviso
      }

      // ── AVISAR: pedido criado há mais de 24h mas ainda não avisado ─────
      if (dueWarn) {
        // Marca na transação, relendo o pedido: duas rodadas ao mesmo tempo
        // não mandam o lembrete duas vezes, e o pedido pago no meio da
        // rodada não recebe "vai cancelar".
        const claimed = await claimCancellationWarning(orderId);
        if (!claimed) continue;

        results.warned++;

        if (customerEmail) {
          const payload = buildPaymentReminder(
            {
              id: orderId,
              items: (order.items ?? []) as EmailItem[],
              totalCents: order.totalCents as number,
              productsCents: order.productsCents as number | undefined,
              shippingCents: order.shippingCents as number | undefined,
              pixDiscountCents: order.pixDiscountCents as number | undefined,
              couponDiscountCents: order.couponDiscountCents as number | undefined,
              discountCents: order.discountCents as number | undefined,
              couponCode: order.couponCode as string | undefined,
              payment: order.payment as { method?: string; cardFeeCents?: number } | undefined,
            },
            customerName.split(' ')[0] || 'cliente',
            guestOrderLink(orderId, order.userId as string, userData),
          );
          await sendEmail({
            to: customerEmail,
            subject: payload.subject,
            text: payload.text,
            html: payload.html,
            from: 'noreply',
            replyTo: CONTACT_EMAIL,
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[expire-orders] erro no pedido %s:', orderId, err);
      results.errors++;
    }
  }

  logInfo('[expire-orders] resultado:', results);
  return NextResponse.json({ ok: true, ...results });
}
