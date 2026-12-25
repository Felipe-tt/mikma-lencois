import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { listPasskeys, removePasskey, summarize } from '@/lib/auth/passkeys';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAuth } from '@/lib/platform/security';
import { hasSecondFactor } from '@/lib/staff/staffMfa';

/** Passkeys da conta logada (perfil). */
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  // Ver e apagar passkeys, como criar, só com login confiável.
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  const list = await listPasskeys(auth.decoded.uid);
  return NextResponse.json(
    { passkeys: list.map(p => summarize(p.id, p)) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

/** Remove uma passkey da conta (?id=). */
export async function DELETE(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  // Equipe só apaga passkey com a segunda etapa nesta sessão. Sem isso, quem
  // tem só a senha apagava as passkeys da pessoa e cadastrava a própria como
  // "primeira" (ver passkey/register), ganhando a segunda etapa.
  const role = (auth.decoded as { role?: string }).role;
  if ((role === 'seller' || role === 'admin') && !hasSecondFactor(auth.decoded)) {
    return NextResponse.json(
      { error: 'Entre com a passkey ou o app autenticador para apagar uma passkey.', code: 'mfa_required' },
      { status: 403 },
    );
  }
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!/^[A-Za-z0-9_-]{16,1400}$/.test(id)) return NextResponse.json({ error: 'Passkey inválida' }, { status: 400 });
  const ok = await removePasskey(auth.decoded.uid, id);
  if (!ok) return NextResponse.json({ error: 'Passkey não encontrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
