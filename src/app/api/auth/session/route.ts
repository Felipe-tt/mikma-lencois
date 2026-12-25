import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isDeviceId } from '@/lib/auth/userDevices';
import { requestPlace } from '@/lib/platform/requestPlace';
import { getClientIp, verifyAuth } from '@/lib/platform/security';
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE, newDeviceId, noteStaffDevice } from '@/lib/staff/staffDevices';
import type { MfaClaims } from '@/lib/staff/staffMfa';
import { signStaffSession, STAFF_SESSION_COOKIE, STAFF_SESSION_MAX_AGE_SECONDS } from '@/lib/staff/staffSession';

/**
 * Chamada pelo AuthContext no cliente sempre que o estado de auth do
 * Firebase muda (login, refresh de token) e a pessoa é seller/admin.
 * Emite um cookie HttpOnly enxuto que o middleware usa só pra decidir se
 * pula a tela de manutenção, não concede nenhum acesso a rota de API,
 * essas continuam exigindo o Bearer token normalmente.
 */
export async function POST(req: NextRequest) {
  // Sem 2FA também: o cookie só serve para pular a tela de manutenção, e
  // o alerta de aparelho novo precisa valer antes da pessoa ligar o 2FA.
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'], allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;

  const secret = process.env.STAFF_SESSION_SECRET;
  if (!secret) {
    // Sem o secret configurado no ambiente, não tem como assinar com
    // segurança, melhor não emitir cookie nenhum do que emitir um sem
    // proteção de verdade contra forjar.
    return NextResponse.json({ ok: false, reason: 'not_configured' });
  }

  const role = (auth.decoded as { role?: string }).role;
  if (role !== 'seller' && role !== 'admin') {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
  }

  const iat = Math.floor(Date.now() / 1000);
  const token = await signStaffSession(
    { uid: auth.decoded.uid, role, exp: iat + STAFF_SESSION_MAX_AGE_SECONDS, iat },
    secret,
  );

  // Aparelho novo da equipe: avisa por e-mail (ver lib/staff/staffDevices.ts).
  // Falha aqui não pode impedir a pessoa de usar o painel.
  // Só o formato que o servidor gera; qualquer outra coisa vira um id novo.
  const saved = req.cookies.get(DEVICE_COOKIE)?.value;
  const deviceId = isDeviceId(saved) ? saved : newDeviceId();
  try {
    await noteStaffDevice({
      uid: auth.decoded.uid,
      email: auth.decoded.email,
      role,
      claims: auth.decoded as MfaClaims,
      deviceId,
      ip: getClientIp(req),
      userAgent: req.headers.get('user-agent'),
      place: requestPlace(req.headers),
    });
  } catch (err) {
    console.error('staff device alert failed:', err);
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: DEVICE_COOKIE_MAX_AGE,
  });
  res.cookies.set(STAFF_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: STAFF_SESSION_MAX_AGE_SECONDS,
  });
  return res;
}

/** Chamada no logout, pra não deixar o cookie de bypass vivo depois que a pessoa sai. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(STAFF_SESSION_COOKIE);
  return res;
}
