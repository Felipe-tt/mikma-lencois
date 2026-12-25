import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { saveAuthStamp } from '@/lib/auth/authStamp';
import { readChallengeLinkRequest } from '@/lib/auth/loginChallenge';
import { issueChallengeTicket } from '@/lib/auth/loginTicket';
import { adminAuth, adminDb } from '@/lib/firebase/admin';

/**
 * "Sim, fui eu", na página do link do e-mail. A página só chama esta rota
 * no clique: abrir o link não confirma (antivírus de e-mail abre links).
 */
export async function POST(req: NextRequest) {
  const link = await readChallengeLinkRequest(adminDb, req, 'confirm');
  if (!link.ok) return link.response;
  const { ref, data, email } = link;
  if (data.denied === true) {
    return NextResponse.json(
      { error: 'Esta tentativa foi bloqueada pelo "Não fui eu". Para entrar, faça login de novo.' },
      { status: 400 },
    );
  }
  if (data.confirmed === true) return NextResponse.json({ ok: true });

  // Não apaga o desafio: a aba que espera ainda consulta o andamento
  // (login-challenge-status) para saber que pode entrar. O próximo login
  // sobrescreve, e a limpeza diária apaga os antigos (lib/platform/retention.ts).
  await ref.update({ confirmed: true, confirmedAt: new Date().toISOString() });
  // Quem confirmou tem o e-mail da conta: o estado dela agora (por exemplo,
  // a senha trocada fora do site) passa a valer (lib/auth/authStamp.ts).
  // Só se o e-mail da conta ainda for este.
  const user = await adminAuth.getUserByEmail(email).catch(() => null);
  if (user && user.email?.toLowerCase() === email) {
    await saveAuthStamp(adminDb, user).catch(err => console.error('[login-confirm] marca', err));
  }
  // A senha foi conferida antes do e-mail sair: a aba que espera (e só ela,
  // que tem o id do desafio) entra e o login vale para a conta.
  if (typeof data.challengeHash === 'string') {
    await issueChallengeTicket(adminDb, email, data.challengeHash).catch(err =>
      console.error('[login-confirm] ticket', err),
    );
  }

  return NextResponse.json({ ok: true });
}
