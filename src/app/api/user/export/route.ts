import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { conversationIdFor } from '@/lib/email/conversationId';
import { optedOutAt } from '@/lib/email/unsubscribe';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { exportSavedCards } from '@/lib/payments/savedCards';
import { withPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, tooManyRequests } from '@/lib/platform/security';

/**
 * O que a loja pagou à transportadora (custo real, cotação no despacho,
 * tarifa final da Uber, reembolsos pedidos à Uber) é dado interno, não do
 * cliente: o que ele pagou de frete é `delivery.priceCents`. Antes só o
 * `realPriceCents` saía; os outros custos iam no arquivo.
 */
const CUSTOS_INTERNOS_ENTREGA = [
  'realPriceCents',
  'shippingCostCents',
  'uberFinalFeeCents',
  'uberFeeCheckedFor',
  'uberRefundRequests',
  'uberRefunds',
  'uberCanceledRides',
  'uberQuoteId',
] as const;
const CUSTOS_INTERNOS_VOLTA = ['feeCents', 'fromFeeCents', 'fromShippingCostCents'] as const;

function semCamposInternos(pedido: Record<string, unknown>): Record<string, unknown> {
  // cpfHash: HMAC interno do CPF (anti-fraude de cupom); addressKey: hash do
  // endereço para cruzar pedidos no antifraude.
  const { cpfHash: _cpf, addressKey: _addr, ...o } = pedido;
  if (o.delivery && typeof o.delivery === 'object') {
    const delivery = { ...(o.delivery as Record<string, unknown>) };
    for (const k of CUSTOS_INTERNOS_ENTREGA) delete delivery[k];
    if (delivery.uberReturn && typeof delivery.uberReturn === 'object') {
      const volta = { ...(delivery.uberReturn as Record<string, unknown>) };
      for (const k of CUSTOS_INTERNOS_VOLTA) delete volta[k];
      delivery.uberReturn = volta;
    }
    o.delivery = delivery;
  }
  return o;
}

export async function GET(req: NextRequest) {
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  // Rate limit: 5 exports por usuário por hora
  const key = `export:${uid}`;
  if (!(await rateLimit(key, 5, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');
  }

  try {
    // Tudo o que a loja guarda ligado à conta (LGPD, direito de acesso),
    // não só perfil e pedidos.
    // O que é guardado pelo e-mail (avise-me, atendimento, descadastro) só
    // sai com o e-mail confirmado: o Firebase aceita cadastro direto pela
    // API, sem código, com o e-mail de outra pessoa (ver lib/auth/guestGuard.ts),
    // e essa conta baixava as mensagens dela com o atendimento.
    const authUser = await adminAuth.getUser(uid).catch(() => null);
    const email = authUser?.emailVerified === true ? authUser.email?.toLowerCase() : undefined;
    const [
      userSnap,
      ordersSnap,
      cartSnap,
      wishSnap,
      reviewsSnap,
      returnsSnap,
      restockSnap,
      messagesSnap,
      passkeysSnap,
      savedCards,
      optOutAt,
      devicesSnap,
    ] = await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      adminDb.collection('orders').where('userId', '==', uid).get(),
      adminDb.doc(`carts/${uid}`).get(),
      adminDb.doc(`wishlists/${uid}`).get(),
      adminDb.collection('reviews').where('userId', '==', uid).get(),
      adminDb.collection('returns').where('userId', '==', uid).get(),
      email ? adminDb.collection('restockRequests').where('email', '==', email).get() : null,
      // Mensagens trocadas com o atendimento por e-mail (a política cita
      // "mensagens para o atendimento" entre os dados guardados).
      email
        ? adminDb.collection('conversations').doc(conversationIdFor(email)).collection('messages').limit(500).get()
        : null,
      adminDb.collection('passkeys').where('uid', '==', uid).get(),
      exportSavedCards(adminDb, uid),
      email ? optedOutAt(email) : null,
      adminDb.doc(`userDevices/${uid}`).get(),
    ]);

    // CPF e telefone abertos (no banco ficam criptografados), sem os campos
    // internos da criptografia.
    const userData: Record<string, unknown> = withPii(userSnap.data());
    for (const k of ['passwordHash', 'cpfEnc', 'phoneEnc', 'cpfHash']) delete userData[k];

    const orders = ordersSnap.docs.map(d => ({ id: d.id, ...semCamposInternos(d.data()) }));

    const exportData = {
      exportedAt: new Date().toISOString(),
      user: { uid, ...userData },
      orders,
      cart: cartSnap.data() ?? null,
      wishlist: wishSnap.data() ?? null,
      reviews: reviewsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      returns: returnsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      restockRequests: restockSnap?.docs.map(d => ({ id: d.id, ...d.data() })) ?? [],
      supportMessages:
        messagesSnap?.docs.map(d => {
          const m = d.data();
          return {
            direction: m.direction,
            subject: m.subject,
            text: m.text,
            createdAt: m.createdAt,
            attachments: (m.attachments ?? []).map((a: { filename?: string }) => a.filename).filter(Boolean),
          };
        }) ?? [],
      // Só o nome e as datas: a chave pública não diz nada sobre a pessoa.
      passkeys: passkeysSnap.docs.map(d => {
        const p = d.data();
        return { name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt };
      }),
      // Bandeira, final e apelido: o token que cobra o cartão não sai daqui.
      savedCards,
      // Descadastro dos e-mails de avaliação e de avise-me (a lista guarda só
      // um código tirado do e-mail): sai a escolha e a data, não o código.
      emailOptOut: optOutAt === null ? null : { optedOut: true, since: optOutAt || null },
      // Aparelhos e países de onde a conta entrou (a política cita os dois).
      // O código do aparelho é um hash do cookie: não sai.
      loginDevices: {
        devices: (
          (devicesSnap.get('devices') as
            Array<{ label?: string; firstSeen?: string; lastSeen?: string }> | undefined) ?? []
        ).map(d => ({ label: d.label ?? null, firstSeen: d.firstSeen ?? null, lastSeen: d.lastSeen ?? null })),
        countries: (devicesSnap.get('countries') as string[] | undefined) ?? [],
      },
    };

    const filename = `meus-dados-${Date.now()}.json`; // não expõe uid no filename

    return new NextResponse(JSON.stringify(exportData, null, 2), {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[user/export]', err);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
