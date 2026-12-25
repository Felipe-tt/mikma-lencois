import * as Sentry from '@sentry/nextjs';
import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { CONTACT_EMAIL, type EmailItem } from '@/lib/email/layout';
import { buildConfirmed } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { orderStockLog } from '@/lib/inventory/stockHistory';
import { autoIssueNfe } from '@/lib/nfe/service';
import { cpfOwnerRef, writeOwnerInTx } from '@/lib/orders/cpfOwner';
import { costsRef, paidOutside } from '@/lib/orders/internalCosts';
import { cancelOrdersReplacedBy } from '@/lib/orders/replacedOrder';
import { storeOrderRisk } from '@/lib/orders/risk';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { logInfo } from '@/lib/platform/log';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { recordShippingCollected } from '@/lib/shipping/shippingLedger';
import { formatCurrency } from '@/lib/utils/format';

/**
 * Confirmação manual de um PIX expirado sem estoque livre pra cobrir: a
 * reserva foi liberada na expiração e o item pode ter sido vendido pra outro
 * cliente. Quem chamou pergunta ao vendedor e repete com `force`.
 */
export class InsufficientStockError extends Error {
  constructor(public readonly skus: string[]) {
    super('INSUFFICIENT_STOCK');
  }
}

interface CartLine {
  sku: string;
  quantity: number;
}
// Pelo SKU: a observação (troca de fronha) é refeita pelo servidor no pedido
// e pode não bater letra por letra com a do carrinho.
const lineKey = (i: CartLine) => i.sku;

/** Carrinho depois da compra: desconta de cada SKU a quantidade comprada. */
export function remainingCartItems<T extends CartLine>(cart: T[], bought: CartLine[]): T[] {
  const left = new Map<string, number>();
  for (const b of bought) left.set(lineKey(b), (left.get(lineKey(b)) ?? 0) + b.quantity);
  return cart.flatMap(item => {
    const take = Math.min(item.quantity, left.get(lineKey(item)) ?? 0);
    if (take > 0) left.set(lineKey(item), (left.get(lineKey(item)) ?? 0) - take);
    const quantity = item.quantity - take;
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
}

/**
 * Confirma um pedido como pago: status -> 'paid', debita estoque real,
 * libera a reserva, limpa o carrinho, notifica o vendedor e envia o e-mail
 * de confirmação pro cliente.
 *
 * Usado tanto pelo webhook real da AbacatePay (pagamento pela plataforma)
 * quanto pela confirmação manual no painel (pagamento por fora: dinheiro,
 * transferência direta, outra plataforma). Mesmo caminho de código para os
 * dois — assim um pedido confirmado manualmente passa exatamente pelos
 * mesmos efeitos colaterais de um pago pela AbacatePay, sem duplicar lógica
 * e sem risco de esquecer de debitar estoque ou notificar em um dos dois.
 *
 * `manual`, quando presente, marca o pedido com quem confirmou e por quê,
 * pra auditoria (nunca deve ser possível confundir com um pagamento real
 * passado pela AbacatePay).
 *
 * Retorna `true` se o pedido foi de fato confirmado agora (idempotente:
 * `false` se não existe ou já não estava mais 'pending_payment' — webhooks
 * duplicados/atrasados e cliques duplicados no botão manual caem aqui sem
 * duplicar nenhum efeito). Lança se a transação falhar, pra quem chamou
 * poder pedir um novo envio (webhook) ou mostrar o erro (painel).
 */
export async function confirmOrderPaid(
  orderId: string,
  txId: string,
  note: string,
  manual?: { uid: string; note: string; force?: boolean },
  /** Valor que o gateway diz ter recebido, quando o evento traz. */
  paidCents?: number,
): Promise<boolean> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  const now = new Date().toISOString();

  let order: FirebaseFirestore.DocumentData | null;
  let lateCapture: FirebaseFirestore.DocumentData | null = null;
  let underpaidOrder: { paidCents: number; totalCents: number } | null = null;
  let duplicate: { message: string } | null = null;
  try {
    order = await adminDb.runTransaction(async tx => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) return null;
      const data = orderSnap.data()!;
      // Confirmação MANUAL também aceita PIX expirado: o cliente pode ter
      // pagado por fora (transferência, dinheiro) depois que o PIX venceu.
      // Nesse caso a reserva já foi liberada na expiração, então só debita
      // a quantidade (sem mexer em reserved). O webhook continua exigindo
      // pending_payment.
      const wasExpired = data.status === 'payment_expired';
      const pay = (data.payment ?? {}) as {
        txId?: string;
        paidAt?: unknown;
        duplicateTxIds?: string[];
        confirmedManually?: boolean;
        confirmedManuallyBy?: string;
      };

      // Reenvio do aviso de um pagamento já contado (o pedido foi pago e
      // depois cancelado/estornado): não é pagamento novo.
      if (!manual && pay.paidAt && pay.txId === txId) return null;

      // Pagamento real chegando com o pedido já cancelado ou expirado (o
      // cliente terminou de pagar a aba do cartão depois de cancelar, ou o
      // vendedor cancelou enquanto ele pagava). Antes isso era ignorado em
      // silêncio: dinheiro recebido, pedido "Cancelado" e ninguém sabia.
      // Não reativa sozinho (o estoque pode já ter ido pra outro cliente);
      // registra e avisa o vendedor pra estornar ou marcar como pago.
      if (!manual && (data.status === 'cancelled' || wasExpired)) {
        const payment = (data.payment ?? {}) as { lateCaptureTxId?: string };
        if (payment.lateCaptureTxId === txId) return null;
        tx.update(orderRef, {
          'payment.lateCaptureTxId': txId,
          'payment.lateCaptureAt': FieldValue.serverTimestamp(),
          // Entra na lista de estornos pendentes do painel até o lojista
          // devolver ou marcar o pedido como pago.
          'payment.refundStatus': 'pending',
          updatedAt: FieldValue.serverTimestamp(),
          ...timelineOnOrder(tx, orderRef, {
            status: data.status,
            at: now,
            note: `Pagamento recebido depois do ${wasExpired ? 'vencimento' : 'cancelamento'} (${note}). ${wasExpired ? 'Marque o pedido como pago se ainda tiver os itens, ou estorne o cliente.' : 'Estorne o cliente.'}`,
          }),
        });
        lateCapture = data;
        return null;
      }

      // Segunda cobrança paga num pedido já pago (ex.: o cliente pagou o QR
      // antigo e o novo): antes era ignorada em silêncio e o cliente pagava
      // duas vezes. Registra uma vez e avisa o vendedor para estornar.
      if (!manual && data.status !== 'pending_payment' && pay.paidAt && pay.txId && pay.txId !== txId) {
        if ((pay.duplicateTxIds ?? []).includes(txId)) return null;
        const msg = paidOutside(pay)
          ? `Pagamento pela AbacatePay (${note}) chegou depois de o pedido ser marcado como pago manualmente. Se o cliente também pagou por fora, estorne um dos dois.`
          : `Segunda cobrança paga (${note}). Estorne a cobrança em dobro pelo aviso no topo do pedido (id ${txId.slice(-8)}).`;
        tx.update(orderRef, {
          'payment.duplicateTxIds': FieldValue.arrayUnion(txId),
          // Valor da cobrança a mais, para o e-mail da devolução.
          ...(typeof paidCents === 'number' && paidCents > 0 ? { [`payment.duplicateCents.${txId}`]: paidCents } : {}),
          updatedAt: FieldValue.serverTimestamp(),
          ...timelineOnOrder(tx, orderRef, { status: data.status, at: now, note: msg }),
        });
        duplicate = { message: msg };
        return null;
      }

      if (data.status !== 'pending_payment' && !(manual && wasExpired)) return null;

      // Defesa em profundidade: o evento é assinado, mas se o txId diferir do
      // registrado no pedido (ex.: cliente pagou um QR antigo depois de gerar
      // outro) NÃO rejeitamos, para não deixar dinheiro recebido com pedido
      // parado. Só deixamos o alerta visível no histórico para conferência.
      const registeredTxId = (data.payment as { txId?: string } | undefined)?.txId;
      const txMismatch = !!registeredTxId && registeredTxId !== txId;
      // Mesmo espírito: valor recebido menor que o total não trava a
      // confirmação (o formato do valor muda entre PIX e cartão), mas fica
      // marcado no pedido e o vendedor é avisado antes de enviar.
      const totalCents = (data.totalCents as number | undefined) ?? 0;
      const underpaid = typeof paidCents === 'number' && paidCents > 0 && paidCents < totalCents;
      if (underpaid) underpaidOrder = { paidCents, totalCents };
      const auditNote = [
        note,
        txMismatch ? `ATENÇÃO: txId do evento difere do registrado (${registeredTxId.slice(-8)})` : '',
        underpaid
          ? `ATENÇÃO: valor recebido ${formatCurrency(paidCents)} é menor que o total ${formatCurrency(totalCents)}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');

      // Leituras antes das escritas (exigência da transação). SKU sem
      // documento de estoque (produto/variação apagado depois do pedido)
      // é pulado: tx.update num doc inexistente derrubava a transação
      // inteira e o pedido pago ficava parado em pending_payment.
      const lines = orderStockLines(data.items);
      const invRefs = lines.map(line => adminDb.collection('inventory').doc(line.sku));
      const invSnaps = invRefs.length > 0 ? await tx.getAll(...invRefs) : [];
      // Primeiro pedido pago com este CPF: a conta vira a dona dele
      // (lib/orders/cpfOwner.ts). Lido aqui, antes das escritas.
      // cpfHash: o mesmo campo de ORDER_CPF_FIELD (couponUsage.ts).
      const cpfHash = typeof data.cpfHash === 'string' && data.cpfHash ? data.cpfHash : null;
      const buyer = typeof data.userId === 'string' && data.userId ? data.userId : null;
      const ownerSnap = cpfHash && buyer ? await tx.get(cpfOwnerRef(cpfHash)) : null;

      if (wasExpired && !manual?.force) {
        const needed = new Map<string, number>();
        lines.forEach(l => needed.set(l.sku, (needed.get(l.sku) ?? 0) + l.quantity));
        const short = [...needed].filter(([sku, qty]) => {
          const inv = invSnaps[invRefs.findIndex(r => r.id === sku)]?.data();
          if (!inv) return false;
          return ((inv.quantity as number) ?? 0) - ((inv.reserved as number) ?? 0) < qty;
        });
        if (short.length > 0) throw new InsufficientStockError(short.map(([sku]) => sku));
      }

      tx.update(orderRef, {
        status: 'paid',
        'payment.paidAt': FieldValue.serverTimestamp(),
        'payment.txId': txId,
        // Marca para o cron da NF-e: só os pedidos ainda sem nota são lidos.
        nfePendente: true,
        ...(txMismatch ? { 'payment.txIdMismatch': true, 'payment.previousTxId': registeredTxId } : {}),
        ...(underpaid ? { 'payment.amountMismatch': { paidCents, totalCents } } : {}),
        // Pagamento atrasado aceito: não há mais o que estornar.
        ...((data.payment as { lateCaptureTxId?: string } | undefined)?.lateCaptureTxId
          ? { 'payment.refundStatus': FieldValue.delete() }
          : {}),
        // Quem marcou e a observação ficam com a equipe (o cliente lê o pedido).
        ...(manual ? { 'payment.confirmedManually': true } : {}),
        updatedAt: FieldValue.serverTimestamp(),
        ...timelineOnOrder(tx, orderRef, { status: 'paid', at: now, note: auditNote }),
      });
      if (manual) {
        tx.set(
          costsRef(orderRef),
          { confirmedManuallyBy: manual.uid, confirmedManuallyNote: manual.note },
          { merge: true },
        );
      }
      if (ownerSnap && cpfHash && buyer) writeOwnerInTx(tx, cpfHash, buyer, ownerSnap);

      // Decrementa quantity (estoque real, debitado de fato) e reserved
      // (libera a reserva feita em create-checkout/create-pix na criação
      // do pedido), ambos pelo mesmo motivo: a venda se concretizou.
      // expandStockLines inclui a fronha trocada (Jogo de Cama) junto.
      lines.forEach((line, i) => {
        if (!invSnaps[i].exists) {
          Sentry.captureMessage('confirm-order-paid: SKU sem documento de estoque', {
            level: 'warning',
            extra: { orderId, sku: line.sku },
          });
          return;
        }
        tx.update(invRefs[i], {
          quantity: FieldValue.increment(-line.quantity),
          ...(wasExpired ? {} : { reserved: FieldValue.increment(-line.quantity) }),
          history: FieldValue.arrayUnion(orderStockLog(orderId, 'online_sale', line.quantity, i, now)),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return data;
    });
  } catch (err) {
    if (err instanceof InsufficientStockError) throw err;
    console.error('Failed to confirm order %s:', orderId, err);
    Sentry.captureException(err, { tags: { route: 'confirm-order-paid' }, extra: { orderId, manual: !!manual } });
    // Relança: o webhook precisa responder erro pro gateway reenviar o
    // evento. Engolir aqui deixava o pedido pago parado e o cron
    // cancelava depois de 48h.
    throw err;
  }

  if (lateCapture) {
    await alertLateCapture(orderId, lateCapture);
    return false;
  }

  if (duplicate) {
    const { message } = duplicate;
    Sentry.captureMessage('confirm-order-paid: cobrança paga em dobro', { level: 'error', extra: { orderId, txId } });
    await adminDb
      .collection('notifications')
      .doc('seller')
      .collection('items')
      .doc()
      .set({
        type: 'duplicate_payment',
        orderId,
        message: `Pedido #${orderId.slice(-8).toUpperCase()}: ${message}`,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});
    await notifySeller({
      title: 'Pagamento em dobro',
      body: `#${orderId.slice(-8).toUpperCase()} · confira e estorne`,
      url: `/painel/pedidos/${orderId}`,
      data: { orderId, event: 'duplicate_payment' },
    });
    return false;
  }

  if (!order) {
    logInfo('Order not found or already processed:', orderId);
    return false;
  }
  revalidateOrderStock(order.items);

  if (underpaidOrder) {
    const { paidCents: got, totalCents: due } = underpaidOrder;
    Sentry.captureMessage('confirm-order-paid: valor recebido menor que o total', {
      level: 'error',
      extra: { orderId, got, due },
    });
    await adminDb
      .collection('notifications')
      .doc('seller')
      .collection('items')
      .doc()
      .set({
        type: 'amount_mismatch',
        orderId,
        message: `Pedido #${orderId.slice(-8).toUpperCase()}: recebido ${formatCurrency(got)}, total ${formatCurrency(due)}. Confira antes de enviar.`,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});
  }

  // ── Caixa de frete: registra o que foi de fato cobrado do cliente ─────
  // Best-effort, nunca deve travar a confirmação do pedido.
  try {
    const shippingCollected = (order.shippingCents as number) ?? 0;
    if (shippingCollected > 0) await recordShippingCollected(shippingCollected);
  } catch (err) {
    console.warn('[shipping-ledger] falha ao registrar coleta do pedido %s:', orderId, err);
  }

  // ── Limpa o carrinho do cliente + notifica vendedor ───────────────────
  // Fora da transação (best-effort, não precisa ser atômico com o
  // pagamento em si). O pedido JÁ foi confirmado como pago acima —
  // uma falha aqui (rede instável, etc.) não pode fazer a função inteira
  // lançar e o chamador (mark-paid-manually, simulate-payment) devolver
  // um 500 pro vendedor como se o pagamento não tivesse sido confirmado.
  // Numa transação, sobre o carrinho atual: o cliente (ou quem tem o link
  // do Montar junto) pode estar mexendo nele agora.
  try {
    const cartRef = adminDb.collection('carts').doc(order.userId as string);
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(cartRef);
      if (!snap.exists) return;
      const cartData = snap.data()!;
      // "Montar junto" ligado: quem estava montando vê que o pedido saiu.
      const share = cartData.share;
      const finished =
        share?.token && !share.paidAt
          ? {
              'share.paidAt': Date.now(),
              'share.paidItems': ((order.items ?? []) as Array<{ quantity?: number }>).reduce(
                (a, i) => a + (i.quantity ?? 0),
                0,
              ),
            }
          : {};
      // Tira só o que foi comprado: o que o cliente pôs no carrinho depois de
      // gerar o PIX continua lá (antes o carrinho era esvaziado inteiro).
      const items = remainingCartItems((cartData.items ?? []) as CartLine[], (order.items ?? []) as CartLine[]);
      // Cupom usado neste pedido sai do carrinho: com limite por cliente ele
      // não vale de novo, e ficava lá parecendo aplicado na próxima compra.
      const usedCoupon =
        order.couponCode && cartData.couponCode === order.couponCode ? { couponCode: FieldValue.delete() } : {};
      tx.update(cartRef, { items, updatedAt: FieldValue.serverTimestamp(), ...finished, ...usedCoupon });
    });
  } catch (err) {
    console.warn(
      '[confirm-order-paid] falha ao limpar o carrinho (best-effort), pedido %s já confirmado:',
      orderId,
      err,
    );
  }

  // Separado do carrinho: sem carrinho (ou com erro nele) o aviso ao
  // vendedor não pode sumir junto.
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'new_order',
      orderId,
      message: manual
        ? `Pedido marcado como pago manualmente: #${orderId.slice(-8).toUpperCase()}`
        : `Novo pedido pago: #${orderId.slice(-8).toUpperCase()}`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(err =>
      console.warn('[confirm-order-paid] falha ao avisar o vendedor, pedido %s já confirmado:', orderId, err),
    );
  logInfo(`Order ${orderId} confirmed, ${note}`);

  // Pedido velho com o PIX vencido que este substitui (o cliente refez a
  // compra): sai agora, sem e-mail (lib/orders/replacedOrder.ts).
  await cancelOrdersReplacedBy(orderId, order).catch(err =>
    console.warn('[confirm-order-paid] pedido refeito %s:', orderId, err),
  );

  // Push pro vendedor (best-effort, nunca deve afetar a confirmação do pedido)
  const payMethodLabel = (order.payment as { method: string }).method === 'pix' ? 'PIX' : 'Cartão';
  await notifySeller({
    title: manual ? 'Pagamento confirmado manualmente' : 'Pagamento confirmado 🎉',
    body: `${summarizeOrderItems((order.items ?? []) as Array<{ productName: string; quantity: number }>)} · ${formatCurrency(order.totalCents as number)} · ${manual ? 'manual' : payMethodLabel}`,
    url: `/painel/pedidos/${orderId}`,
    data: { orderId, event: 'payment_confirmed' },
  });

  // ── Email de confirmação ao cliente ───────────────────────────────────
  // Fora do batch (best-effort, falha de email não reverte o pedido)
  try {
    const userSnap = await adminDb
      .collection('users')
      .doc(order.userId as string)
      .get();
    const userData = userSnap.data() ?? {};
    // Primeiro nome, como nos outros e-mails ("Olá, Maria!", não o nome inteiro).
    const customerName = String(userData.name ?? userData.displayName ?? '').split(' ')[0] || 'cliente';

    let customerEmail = userData.email as string | undefined;
    if (!customerEmail) {
      try {
        const authUser = await adminAuth.getUser(order.userId as string);
        customerEmail = authUser.email;
      } catch {
        console.warn(`[confirm-order-paid] não foi possível obter email do Auth para uid=${order.userId}`);
      }
    }

    if (customerEmail) {
      // Layout único dos e-mails de pedido; nomes de produto escapados pelo
      // template (antes entravam crus no HTML). replyTo: o e-mail convida a
      // responder, e antes a resposta ia pro noreply e se perdia.
      const payload = buildConfirmed(
        {
          id: orderId,
          items: order.items as EmailItem[],
          totalCents: order.totalCents as number,
          payment: order.payment as { method: string },
          productsCents: order.productsCents as number | undefined,
          shippingCents: order.shippingCents as number | undefined,
          pixDiscountCents: order.pixDiscountCents as number | undefined,
          couponDiscountCents: order.couponDiscountCents as number | undefined,
          discountCents: order.discountCents as number | undefined,
          couponCode: order.couponCode as string | undefined,
          delivery: order.delivery as { label?: string; estimatedDays?: number; carrier?: string | null } | undefined,
        },
        customerName,
        new Date(),
        guestOrderLink(orderId, order.userId as string, userData, GUEST_EMAIL_LINK_TTL_MS),
      );
      await sendEmail({
        to: customerEmail,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        from: 'noreply',
        replyTo: CONTACT_EMAIL,
      });

      // Sem o e-mail do cliente no log (dado pessoal desnecessário).
      logInfo('[confirm-order-paid] e-mail de confirmação enviado, pedido %s', orderId);
    }
  } catch (emailErr) {
    // Falha de email não deve quebrar a confirmação, pedido já foi confirmado
    console.error('[confirm-order-paid] falha ao enviar email de confirmação:', emailErr);
  }

  // Detector de golpe: risco alto segura o envio e a nota até a equipe conferir.
  await Promise.race([storeOrderRisk(orderId), new Promise(r => setTimeout(r, 5_000))]);

  // Nota fiscal automática (se ligada no painel). No máximo 8s aqui: o resto
  // segue pelo cron de NF-e, que consulta e reenvia pela mesma referência.
  await Promise.race([autoIssueNfe(orderId), new Promise(r => setTimeout(r, 8_000))]);

  return true;
}

// Avisa o vendedor de um pagamento que chegou com o pedido já cancelado ou
// expirado. Tudo best-effort: o registro no pedido já foi feito na transação.
async function alertLateCapture(orderId: string, order: FirebaseFirestore.DocumentData) {
  const code = orderId.slice(-8).toUpperCase();
  const total = formatCurrency(order.totalCents as number);
  // PIX vencido ainda pode ser marcado como pago (se houver estoque); pedido
  // cancelado não volta, só estorno.
  const expired = order.status === 'payment_expired';
  const what = expired ? 'estava com o PIX vencido' : 'já estava cancelado';
  const action = expired ? 'Marque como pago se ainda tiver os itens, ou estorne.' : 'Estorne o cliente.';
  Sentry.captureMessage('confirm-order-paid: pagamento depois do cancelamento', {
    level: 'error',
    extra: { orderId, status: order.status },
  });
  try {
    await adminDb
      .collection('notifications')
      .doc('seller')
      .collection('items')
      .doc()
      .set({
        type: 'late_payment',
        orderId,
        message: `Pagamento de ${total} recebido no pedido #${code}, que ${what}. ${action}`,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
  } catch (err) {
    console.warn('[confirm-order-paid] falha ao notificar pagamento atrasado do pedido %s:', orderId, err);
  }
  await notifySeller({
    title: expired ? 'Pagamento em PIX vencido' : 'Pagamento em pedido cancelado',
    body: `#${code} · ${total} · ${expired ? 'marque como pago ou estorne' : 'estorne o cliente'}`,
    url: `/painel/pedidos/${orderId}`,
    data: { orderId, event: 'late_payment' },
  });
}
