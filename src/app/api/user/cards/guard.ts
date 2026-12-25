import type { DecodedIdToken } from 'firebase-admin/auth';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isGuestToken } from '@/lib/auth/guestAccess';
import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { adminDb } from '@/lib/firebase/admin';
import { cardEnv, type CardEnv } from '@/lib/payments/savedCards';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { tooManyRequests, verifyAuth } from '@/lib/platform/security';
import { getSettings } from '@/lib/settings/settings';

/**
 * Porta das rotas de cartões salvos: login conferido e confiável (com a
 * senha vazada não dá para ver nem mexer nos cartões), conta de verdade
 * (convidado não salva cartão), limite por conta e o ambiente da
 * AbacatePay ligado no painel.
 */
export async function cardsCaller(
  req: NextRequest,
  limit: { name: string; max: number },
): Promise<NextResponse | { decoded: DecodedIdToken; uid: string; env: CardEnv }> {
  const auth = await verifyAuth(req, { allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  if (isGuestToken(auth.decoded)) {
    return NextResponse.json({ error: 'Crie uma conta para salvar cartões.' }, { status: 403 });
  }
  const key = `${limit.name}:${auth.decoded.uid}`;
  if (!(await rateLimit(key, limit.max, 10 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(key));
  const settings = await getSettings();
  return { decoded: auth.decoded, uid: auth.decoded.uid, env: cardEnv(!!settings.abacatePaySandboxMode) };
}
