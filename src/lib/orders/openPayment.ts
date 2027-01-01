import type { DecodedIdToken } from 'firebase-admin/auth';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { guardGuestPayment } from '@/lib/auth/guestGuard';
import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { abacatePayKey } from '@/lib/payments/abacatepayApi';
import { MAINTENANCE_PAY_ERROR, storeClosedFor } from '@/lib/platform/maintenanceAccess.server';
import { withPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { tooManyRequests } from '@/lib/platform/security';
import { getSettingsNow } from '@/lib/settings/settings';

type Settings = Awaited<ReturnType<typeof getSettingsNow>>['settings'];

interface PaymentCaller {
  decoded: DecodedIdToken;
  uid: string;
  settings: Settings;
  abacateSandbox: boolean;
  abacateKey: string;
}

const sessionExpired = () => NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });

/**
 * Portas comuns a create-pix e create-checkout, antes de olhar o carrinho:
 * limite por IP, login conferido (token vencido ou revogado vira 401, não
 * 500), convidado com reCAPTCHA, login confiável, limite por conta, vendas
 * pausadas e a chave da AbacatePay do ambiente escolhido no painel.
 */
export async function openPayment(
  req: NextRequest,
  ip: string,
  limits: { name: 'pix' | 'checkout'; perIpPerHour: number; perUserPerHour: number },
): Promise<NextResponse | PaymentCaller> {
  const ipKey = `${limits.name}:ip:${ip}`;
  if (!(await rateLimit(ipKey, limits.perIpPerHour, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(ipKey));
  }

  const header = req.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return sessionExpired();
  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(header.slice(7), true);
  } catch {
    return sessionExpired();
  }
  const uid = decoded.uid;

  // Convidado: precisa ter feito o registro com reCAPTCHA; limite por IP.
  const guestBlock = await guardGuestPayment(decoded, ip);
  if (guestBlock) return guestBlock;
  // Senha usada direto no Firebase, sem a checagem do site: não compra no
  // nome da conta. O pedido e a nota fiscal sairiam com o nome e o CPF da
  // pessoa, para entregar onde o invasor quisesse.
  const untrusted = await requireTrustedLogin(adminDb, decoded);
  if (untrusted) return untrusted;

  const uidKey = `${limits.name}:uid:${uid}`;
  if (!(await rateLimit(uidKey, limits.perUserPerHour, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(uidKey));
  }

  // Lidas agora (não do cache de 1 min da instância): o que se cobra segue
  // o que o painel acabou de salvar. Vendas pausadas: nenhum pedido novo.
  const { settings, pausedNotice: paused } = await getSettingsNow();
  if (paused) return NextResponse.json({ error: paused, code: 'sales_paused' }, { status: 503 });
  if (await storeClosedFor(req, ip)) {
    return NextResponse.json({ error: MAINTENANCE_PAY_ERROR, code: 'maintenance' }, { status: 503 });
  }

  const abacateSandbox = !!settings.abacatePaySandboxMode;
  const abacateKey = abacatePayKey(abacateSandbox);
  if (!abacateKey) {
    console.error(abacateSandbox ? 'ABACATEPAY_SANDBOX_API_KEY not set' : 'ABACATEPAY_API_KEY not set');
    return NextResponse.json(
      { error: 'Pagamento indisponível no momento. Tente em alguns minutos.', code: 'payment_off' },
      { status: 500 },
    );
  }

  return { decoded, uid, settings, abacateSandbox, abacateKey };
}

/**
 * Cadastro do cliente com CPF e telefone abertos, e a cópia do nome e do
 * e-mail que vai no pedido: a lista de pedidos do painel lia o cadastro de
 * cada cliente, uma leitura por pedido.
 */
export async function orderCustomer(uid: string) {
  const userSnap = await adminDb.collection('users').doc(uid).get();
  const userData = withPii(userSnap.data());
  return {
    userData,
    customerName: ((userData.name ?? userData.displayName ?? '') as string).slice(0, 120),
    customerEmail: ((userData.email ?? '') as string).slice(0, 200),
  };
}
