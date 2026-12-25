import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { TOKEN_RE } from '@/lib/cart/constants';
import { applySharedCartChange, getSharedCartLinkSnap } from '@/lib/cart/repository.server';
import { sharedCartChangeSchema } from '@/lib/cart/schema';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, validateBody, verifyAuth, tooManyRequests } from '@/lib/platform/security';

/** Alteração feita por quem abriu o link "Montar junto". */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'Link inválido.' }, { status: 404 });
  if (!(await rateLimit(`cart-shared:${getClientIp(req)}`, 60, 60_000))) {
    return tooManyRequests(
      rateLimitRetryAfter(`cart-shared:${getClientIp(req)}`),
      'Muitas alterações seguidas. Aguarde um pouco.',
    );
  }
  const parsed = await validateBody(req, sharedCartChangeSchema);
  if (!parsed.ok) return parsed.response;
  const { by, viewer, change } = parsed.data;
  const who = by || 'Alguém';
  // Entrar exige uma sessão (o navegador abre uma anônima): é o uid dela que
  // as regras do Firestore deixam ler o carrinho (share.members).
  let member: string | null = null;
  if (change.op === 'join') {
    const auth = await verifyAuth(req);
    if (!auth.ok) return auth.response;
    member = auth.decoded.uid;
  }

  const link = (await getSharedCartLinkSnap(token)).data();
  if (!link || link.expiresAt.toMillis() < Date.now()) {
    return NextResponse.json({ error: 'Esse link expirou ou foi desligado.' }, { status: 410 });
  }
  try {
    const result = await applySharedCartChange({ token, ownerUid: link.uid, member, who, viewer, change });
    if ('error' in result) return NextResponse.json(result, { status: 409 });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: 'Não deu para salvar. Tente de novo.' }, { status: 500 });
  }
}
