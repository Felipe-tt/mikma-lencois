import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import {
  contabilDoc,
  monthLabel,
  normalizeRate,
  saveContabilRates,
  tokenValid,
  type ContabilState,
} from '@/lib/nfe/contabilidade';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';

/**
 * POST /api/nfe/aliquotas: a tela da contabilidade (sem login, pelo link do
 * e-mail). Só com { t } devolve o mês e as alíquotas atuais; com ibs e cbs,
 * grava. O link é o único acesso: vale até vencer ou até sair o do mês
 * seguinte, e pode ser usado de novo para corrigir.
 */
const bodySchema = z.object({
  t: z.string().min(1).max(100),
  ibs: z.string().max(10).optional(),
  cbs: z.string().max(10).optional(),
});

const INVALID = 'Este link não vale mais. Use o do e-mail mais recente ou responda o e-mail pedindo outro.';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!(await rateLimit(`nfe-aliquotas:${ip}`, 20, 10 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`nfe-aliquotas:${ip}`));
  }
  const parsed = await validateBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const { t, ibs, cbs } = parsed.data;
  const now = Date.now();
  const state = ((await contabilDoc().get()).data() ?? {}) as ContabilState;
  if (!tokenValid(state, t, now)) return NextResponse.json({ error: INVALID }, { status: 404 });

  const month = state.tokenMonth!;
  if (ibs === undefined && cbs === undefined) {
    const s = (await adminDb.collection('settings').doc('store').get()).data() ?? {};
    return NextResponse.json({
      mes: monthLabel(month),
      ibs: typeof s.nfePIBSSN === 'string' ? s.nfePIBSSN : '',
      cbs: typeof s.nfePCBSSN === 'string' ? s.nfePCBSSN : '',
      preenchido: state.filledMonth === month,
    });
  }

  const ibsN = normalizeRate(ibs);
  const cbsN = normalizeRate(cbs);
  if (ibsN === null || cbsN === null) {
    return NextResponse.json(
      { error: 'Use números de 0 a 99,9999, com até 4 casas depois da vírgula (ex.: 1,2345).' },
      { status: 400 },
    );
  }
  await saveContabilRates(state, ibsN, cbsN, now, 'contabilidade');
  return NextResponse.json({ ok: true, mes: monthLabel(month), ibs: ibsN, cbs: cbsN });
}
