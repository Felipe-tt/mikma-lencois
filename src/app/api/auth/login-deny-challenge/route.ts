import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { restampAccount } from '@/lib/auth/authStamp';
import { generateActionToken } from '@/lib/auth/authToken';
import { readChallengeLinkRequest, DENY_WINDOW_MS } from '@/lib/auth/loginChallenge';
import { forgetTrustedLogins } from '@/lib/auth/loginTicket';
import { adminAuth, adminDb } from '@/lib/firebase/admin';

/**
 * "Não fui eu", na página do link do e-mail de confirmação de login.
 * Bloqueia a tentativa (a aba que esperava não entra) e, como quem tentou
 * entrar acertou a senha, devolve o link para criar uma nova. Quem tem o
 * link do e-mail tem a caixa de entrada, que é o mesmo que o "esqueci minha
 * senha" pede.
 */
export async function POST(req: NextRequest) {
  const link = await readChallengeLinkRequest(adminDb, req, 'deny', { validForMs: DENY_WINDOW_MS });
  if (!link.ok) return link.response;
  const { ref, data, email, ip } = link;

  await ref.update({ denied: true, deniedAt: new Date().toISOString(), confirmed: false });
  console.warn('[login] tentativa bloqueada pela dona da conta pelo "Não fui eu"');

  const user = await adminAuth.getUserByEmail(email).catch(() => null);
  if (!user || user.disabled) return NextResponse.json({ ok: true });

  // Tinha confirmado sem querer: o ticket ainda não usado sai e as sessões
  // abertas da conta caem, no banco também (a aba pode ter entrado).
  if (data.confirmed === true) {
    if (typeof data.challengeHash === 'string') {
      await adminDb
        .collection('login_tickets')
        .doc(data.challengeHash)
        .delete()
        .catch(() => {});
    }
    await adminAuth.revokeRefreshTokens(user.uid).catch(err => console.error('[login-deny] revoke', err));
    await forgetTrustedLogins(adminDb, user.uid).catch(err => console.error('[login-deny] logins confiáveis', err));
    await restampAccount(adminDb, adminAuth, user.uid).catch(err => console.error('[login-deny] marca', err));
  }

  // Mesmo formato do "esqueci minha senha" (api/auth/send-reset).
  const resetToken = generateActionToken();
  await adminDb
    .collection('password_resets')
    .doc(email)
    .set({
      email,
      token: resetToken,
      expiresAt: Date.now() + 15 * 60 * 1000,
      attempts: 0,
      ip,
      createdAt: new Date().toISOString(),
    });
  return NextResponse.json({
    ok: true,
    reset: `/redefinir-senha?email=${encodeURIComponent(email)}&token=${resetToken}`,
  });
}
