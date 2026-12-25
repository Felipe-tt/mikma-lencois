import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { readJson } from '@/lib/platform/body';
import { rateLimit } from '@/lib/platform/rateLimit';
import { sameSecret } from '@/lib/platform/sameSecret';
import { getClientIp, tooManyWaitMinutes } from '@/lib/platform/security';

const schema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  token: z.string().min(20).max(100),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  // Rate limit: 10 tentativas por IP por 15 min (mais generoso que antes,
  // já que não há mais digitação manual sujeita a erro de dedo, só
  // protege contra tentativas de adivinhar/forçar o token).
  const ipKey = `verify-code:${ip}`;
  if (!(await rateLimit(ipKey, 10, 15 * 60 * 1000))) {
    return tooManyWaitMinutes(ipKey);
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Link inválido' }, { status: 400 });
  }

  const { email, token } = parsed.data;

  const ref = adminDb.collection('email_verifications').doc(email);
  const snap = await ref.get();

  if (!snap.exists) {
    return NextResponse.json({ error: 'Link expirado. Solicite um novo.' }, { status: 400 });
  }

  const data = snap.data()!;

  // Expirado. Não apaga: quem já confirmou tem 30 min a mais para criar a
  // senha (register), e qualquer um que soubesse o e-mail derrubava o
  // cadastro chamando esta rota. A limpeza diária apaga (lib/platform/retention.ts).
  if (Date.now() > data.expiresAt) {
    return NextResponse.json({ error: 'Link expirado. Solicite um novo.' }, { status: 400 });
  }

  // Token errado só conta a tentativa, não apaga o link: antes, 10 tentativas
  // com o e-mail de outra pessoa invalidavam o link dela (mesmo cuidado de
  // reset-password). O token tem 256 bits e o limite por IP segura a força bruta.
  // Comparação em tempo constante: ver lib/platform/sameSecret.ts.
  if (!sameSecret(data.token, token)) {
    await ref.update({ attempts: (data.attempts ?? 0) + 1 });
    return NextResponse.json({ error: 'Link inválido ou já utilizado.' }, { status: 400 });
  }

  // Token correto, marca como verificado
  await ref.update({ verified: true, verifiedAt: new Date().toISOString(), ip });

  return NextResponse.json({ ok: true, name: data.name });
}
