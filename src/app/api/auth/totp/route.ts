import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { readJson } from '@/lib/platform/body';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requestPlace } from '@/lib/platform/requestPlace';
import { getClientIp, tooManyRequests, verifyAuth } from '@/lib/platform/security';
import { hasSecondFactor, usedFirebaseSecondFactor } from '@/lib/staff/staffMfa';
import { approveEnrolledTotp, reviewSecondFactor, startTotpIntent } from '@/lib/staff/staffTotp';

const FACTOR_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * App autenticador da equipe (ver lib/staff/staffTotp.ts), em três passos:
 * - { step: 'intent' }: antes do cadastro, numa sessão com a segunda etapa;
 * - { step: 'approve', factorId }: depois do enroll no cliente;
 * - { step: 'sync' }: o painel confere o TOTP desta sessão (token sem o
 *   claim mfaOk: TOTP de antes da trava ou cadastrado por fora).
 */
export async function POST(req: NextRequest) {
  const body = (await readJson(req, 4096).catch(() => null)) as { step?: unknown; factorId?: unknown } | null;
  const step = body?.step;
  // intent exige a segunda etapa; approve e sync servem justamente a quem
  // ainda não tem o TOTP no claim.
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'], allowWithoutSecondFactor: step !== 'intent' });
  if (!auth.ok) return auth.response;
  const { uid } = auth.decoded;
  if (!(await rateLimit(`totp:${uid}`, 20, 10 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`totp:${uid}`), 'Muitas tentativas. Aguarde alguns minutos.');
  }
  const info = { ip: getClientIp(req), userAgent: req.headers.get('user-agent'), place: requestPlace(req.headers) };

  try {
    if (step === 'intent') {
      await startTotpIntent(uid);
      return NextResponse.json({ ok: true });
    }
    if (step === 'approve' && typeof body?.factorId === 'string' && FACTOR_ID.test(body.factorId)) {
      if (await approveEnrolledTotp(auth.decoded, body.factorId, info)) return NextResponse.json({ ok: true });
      return NextResponse.json(
        {
          error: 'Este app autenticador não foi aprovado. Entre com a passkey e ligue o app de novo.',
          code: 'totp_not_approved',
        },
        { status: 403 },
      );
    }
    if (step === 'sync') {
      const approved =
        hasSecondFactor(auth.decoded) ||
        (usedFirebaseSecondFactor(auth.decoded) && (await reviewSecondFactor(auth.decoded, info)));
      return NextResponse.json({ approved }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
  } catch (err) {
    console.error('[auth/totp]', err);
    return NextResponse.json({ error: 'Não foi possível concluir. Tente de novo.' }, { status: 500 });
  }
}
