import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { BASE_URL, CONTACT_EMAIL, STORE_NAME } from '@/lib/email/layout';
import { sendEmail, emailEnabled } from '@/lib/email/send';
import { deliveryStatusEmailHtml } from '@/lib/email/templates';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { trackingUrl } from '@/lib/shipping/carriers';

interface OrderLike {
  userId?: string;
  customerName?: string;
  customerEmail?: string;
  /** Código de entrega da Uber (PIN), quando a corrida pede. */
  delivery?: { pin?: string | null; carrier?: string | null; trackingCode?: string | null };
}

/**
 * Manda um e-mail curto pro cliente quando a entrega Uber Direct muda pra
 * um status que ele realmente precisa saber (saiu pra entrega / chegou).
 * Best-effort: nunca lança, falha de e-mail não pode derrubar o webhook
 * (o Uber reenviaria o evento em loop se recebesse erro 5xx daqui).
 */
export async function notifyCustomerDeliveryStatus(
  orderId: string,
  order: OrderLike,
  uberStatus: 'pickup_complete' | 'delivered' | 'canceled' | 'returned' | 'at_agency',
): Promise<void> {
  if (!emailEnabled()) return;

  try {
    let email = order.customerEmail;
    let name = order.customerName || 'Cliente';

    if (!email && order.userId) {
      try {
        const authUser = await adminAuth.getUser(order.userId);
        email = authUser.email ?? undefined;
        name = authUser.displayName || name;
      } catch {
        // conta pode ter sido removida, sem problema, só não manda
      }
    }
    if (!email) return;

    const shortId = orderId.slice(-8).toUpperCase();
    // Convidado não tem senha: sem o link de acesso, "Acompanhar entrega"
    // caía no login e ele não via o mapa nem o código de entrega.
    const profile = order.userId
      ? await adminDb
          .collection('users')
          .doc(order.userId)
          .get()
          .then(s => s.data())
          .catch(() => undefined)
      : undefined;
    const orderUrl =
      (order.userId && guestOrderLink(orderId, order.userId, profile, GUEST_EMAIL_LINK_TTL_MS)) ||
      `${BASE_URL}/pedidos/${orderId}`;

    // O endereço da agência e o prazo ficam no site dos Correios, não no do pedido.
    const code = order.delivery?.trackingCode?.trim().toUpperCase() ?? '';
    const carrierUrl = code ? trackingUrl(order.delivery?.carrier ?? '', code) : null;

    const COPY: Record<typeof uberStatus, { subject: string; headline: string; body: string; button: string }> = {
      pickup_complete: {
        subject: `Pedido #${shortId} saiu para entrega | ${STORE_NAME}`,
        headline: 'Seu pedido saiu para entrega',
        body: 'O entregador já pegou seu pedido na loja e está indo até você. Dá para acompanhar no mapa, em tempo real.',
        button: 'Acompanhar entrega',
      },
      delivered: {
        subject: `Pedido #${shortId} entregue | ${STORE_NAME}`,
        headline: 'Pedido entregue',
        body: 'Seu pedido foi entregue. Esperamos que você goste! Se algo não estiver certo, é só responder este e-mail.',
        button: 'Ver pedido',
      },
      canceled: {
        subject: `Atualização do pedido #${shortId} | ${STORE_NAME}`,
        headline: 'Vamos chamar outro entregador',
        body: 'O entregador que ia levar seu pedido não pôde seguir com a entrega. Já estamos chamando outro, você não precisa fazer nada.',
        button: 'Ver pedido',
      },
      at_agency: {
        subject: `Pedido #${shortId} espera você na agência dos Correios | ${STORE_NAME}`,
        headline: 'Seu pedido está na agência dos Correios',
        body:
          'Os Correios deixaram seu pedido para você buscar na agência. Leve um documento com foto' +
          (code ? ` e o código ${code}` : '') +
          '. Veja no site dos Correios o endereço e até quando buscar: depois do prazo, o pacote volta para a loja.',
        button: carrierUrl ? 'Ver agência e prazo' : 'Ver pedido',
      },
      returned: {
        subject: `Atualização do pedido #${shortId} | ${STORE_NAME}`,
        headline: 'Seu pedido voltou para a loja',
        body: 'Não conseguimos entregar seu pedido e ele voltou para a loja. Vamos falar com você para combinar uma nova entrega, por enquanto você não precisa fazer nada.',
        button: 'Ver pedido',
      },
    };

    const copy = COPY[uberStatus];
    const actionUrl = uberStatus === 'at_agency' && carrierUrl ? carrierUrl : orderUrl;
    // Corrida com código: sem ele o entregador não conclui a entrega.
    const pin =
      typeof order.delivery?.pin === 'string' && /^\d{4,8}$/.test(order.delivery.pin) ? order.delivery.pin : null;
    const deliveryCode = uberStatus === 'pickup_complete' && pin ? pin : undefined;
    const greetingName = name.trim().split(/\s+/)[0] || 'cliente';

    await sendEmail({
      to: email,
      subject: copy.subject,
      text: [
        `Olá, ${greetingName}! ${copy.body}`,
        ...(deliveryCode
          ? ['', `Código de entrega: ${deliveryCode}. Fale este código para o entregador na hora de receber.`]
          : []),
        '',
        'Veja os detalhes:',
        actionUrl,
      ].join('\n'),
      html: deliveryStatusEmailHtml({
        greetingName,
        headline: copy.headline,
        bodyText: copy.body,
        buttonLabel: copy.button,
        actionUrl,
        eyebrow: `Pedido #${shortId}`,
        deliveryCode,
      }),
      replyTo: CONTACT_EMAIL,
    });
  } catch (err) {
    console.error('[notifyCustomerDeliveryStatus] falha ao enviar e-mail (best-effort, ignorado):', err);
  }
}
