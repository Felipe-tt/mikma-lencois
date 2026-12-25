import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { readGuestAccessToken } from '@/lib/auth/guestAccess';
import { guestAccessSchema } from '@/lib/auth/schema';
import { adminAuth } from '@/lib/firebase/admin';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';

/**
 * Troca o link de acesso do convidado (lib/auth/guestAccess.ts) por uma sessão:
 * devolve um custom token do próprio convidado, com a marca `guest`, e o
 * navegador entra com signInWithCustomToken.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const key = `guest-access-login:ip:${ip}`;
  if (!(await rateLimit(key, 20, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(key));
  const body = await validateBody(req, guestAccessSchema);
  if (!body.ok) return body.response;

  const access = readGuestAccessToken(body.data.token);
  if (!access) {
    return NextResponse.json(
      { error: 'Este link venceu ou não vale mais. Peça outro na página do pedido.' },
      { status: 400 },
    );
  }
  // O pedido pode ter ido para uma conta (o convidado criou conta depois).
  const uid = (await getOrderSnap(access.orderId)).get('userId');
  const owner = uid === access.uid ? await adminAuth.getUser(uid).catch(() => null) : null;
  if (!owner || owner.email || owner.providerData.length > 0) {
    return NextResponse.json(
      { error: 'Este pedido agora está numa conta. Entre com o seu e-mail.', code: 'account' },
      { status: 409 },
    );
  }
  if (owner.disabled) return NextResponse.json({ error: 'Não foi possível abrir este pedido.' }, { status: 403 });

  try {
    return NextResponse.json({ token: await adminAuth.createCustomToken(access.uid, { guest: true }) });
  } catch (err) {
    console.error('[guest-access] custom token falhou:', err);
    return NextResponse.json(
      { error: 'Não deu para abrir o pedido agora. Tente de novo em alguns minutos.' },
      { status: 500 },
    );
  }
}
