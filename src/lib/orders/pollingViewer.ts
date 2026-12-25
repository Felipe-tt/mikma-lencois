import { NextResponse, type NextRequest } from 'next/server';

import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { extractBearer } from '@/lib/platform/security';
import { hasSecondFactor } from '@/lib/staff/staffMfa';

/**
 * Quem consulta o pedido em loop (PIX na tela, corrida da Uber): o uid e se
 * é da equipe. Equipe confere se o acesso não foi revogado (removido da
 * equipe há pouco ainda tem token válido por até 1h). Quem chama ainda
 * confere se o pedido é do uid.
 *
 * Comprador precisa de login confiável, como nas outras rotas do pedido
 * (lib/auth/loginTicket.ts): quem entrou direto no Firebase com uma senha
 * vazada via a foto da entrega (a porta da casa). Convidado e passkey não
 * pagam a consulta extra (isTrustedLogin só lê o banco para senha e Google).
 */
export async function pollingViewer(req: NextRequest): Promise<NextResponse | { uid: string; staff: boolean }> {
  const bearer = extractBearer(req);
  if ('response' in bearer) return bearer.response;
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(bearer.token);
  } catch {
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
  }
  const role = (decoded as { role?: string }).role ?? '';
  const staff =
    (role === 'seller' || role === 'admin') &&
    hasSecondFactor(decoded) &&
    (await adminAuth.verifyIdToken(bearer.token, true).then(
      () => true,
      () => false,
    ));
  if (!staff) {
    const refused = await requireTrustedLogin(adminDb, decoded);
    if (refused) return refused;
  }
  return { uid: decoded.uid, staff };
}
