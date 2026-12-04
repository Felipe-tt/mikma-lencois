import { NextResponse, type NextRequest } from 'next/server';
import { adminAuth } from '@/lib/firebase/admin';
import { extractBearer } from '@/lib/security';
import { hasSecondFactor } from '@/lib/staffMfa';

/**
 * Quem consulta o pedido em loop (PIX na tela, corrida da Uber): o uid e se
 * é da equipe. Equipe confere se o acesso não foi revogado (removido da
 * equipe há pouco ainda tem token válido por até 1h). Comprador não
 * precisa: só vê o próprio pedido, e assim o polling não paga a consulta
 * extra. Quem chama ainda confere se o pedido é do uid.
 */
export async function pollingViewer(req: NextRequest): Promise<NextResponse | { uid: string; staff: boolean }> {
  const bearer = extractBearer(req);
  if ('response' in bearer) return bearer.response;
  try {
    const decoded = await adminAuth.verifyIdToken(bearer.token);
    const role = (decoded as { role?: string }).role ?? '';
    const staff = (role === 'seller' || role === 'admin') && hasSecondFactor(decoded)
      && await adminAuth.verifyIdToken(bearer.token, true).then(() => true, () => false);
    return { uid: decoded.uid, staff };
  } catch {
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
  }
}
