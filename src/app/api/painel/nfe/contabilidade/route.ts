import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  brMonth,
  accountingDoc,
  accountingSummary,
  sendAccountingLink,
  type AccountingState,
} from '@/lib/nfe/accounting';
import { accountingSchema } from '@/lib/nfe/schema';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireAdmin, tooManyRequests, validateBody } from '@/lib/platform/security';

/**
 * Contabilidade das alíquotas do IBS e da CBS (só admin).
 * GET: e-mail cadastrado, último envio e últimas respostas.
 * POST { email }: troca o e-mail (o link antigo para de valer).
 * POST { enviar: true }: manda o link do mês agora.
 */
const read = async () => ((await accountingDoc().get()).data() ?? {}) as AccountingState;

export async function GET(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  return NextResponse.json(accountingSummary(await read()));
}

export async function POST(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  if (!(await rateLimit(`nfe-contabil:${who.uid}`, 10, 60 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`nfe-contabil:${who.uid}`));
  }
  const parsed = await validateBody(req, accountingSchema);
  if (!parsed.ok) return parsed.response;
  const { email, enviar } = parsed.data;

  if (email !== undefined) {
    if (email && !z.string().email().safeParse(email).success) {
      return NextResponse.json({ error: 'E-mail inválido.' }, { status: 400 });
    }
    // E-mail novo (ou apagado): o link mandado para o antigo deixa de valer.
    await accountingDoc().set({ email, tokenHash: '', tokenMonth: '', sends: 0 }, { merge: true });
  }
  if (enviar) {
    const state = await read();
    if (!state.email) return NextResponse.json({ error: 'Cadastre o e-mail da contabilidade antes.' }, { status: 400 });
    const now = Date.now();
    await sendAccountingLink(state, brMonth(now).month, now, false);
  }
  return NextResponse.json(accountingSummary(await read()));
}
