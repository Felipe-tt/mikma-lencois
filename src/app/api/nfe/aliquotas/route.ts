import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import {
  accountingDoc,
  monthLabel,
  normalizeRate,
  saveAccountingRates,
  tokenValid,
  type AccountingState,
} from '@/lib/nfe/accounting';
import { taxRatesSchema } from '@/lib/nfe/schema';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';
import { getStoreSettingsSnap } from '@/lib/settings/repository.server';

const INVALID = 'Este link não vale mais. Use o do e-mail mais recente ou responda o e-mail pedindo outro.';

/**
 * POST /api/nfe/aliquotas: a tela da contabilidade (sem login, pelo link do
 * e-mail). Só com { t } devolve o mês e as alíquotas atuais; com ibs e cbs,
 * grava. O link é o único acesso: vale até vencer ou até sair o do mês
 * seguinte, e pode ser usado de novo para corrigir.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!(await rateLimit(`nfe-aliquotas:${ip}`, 20, 10 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`nfe-aliquotas:${ip}`));
  }
  const parsed = await validateBody(req, taxRatesSchema);
  if (!parsed.ok) return parsed.response;
  const { t, ibs, cbs } = parsed.data;
  const now = Date.now();
  const state = ((await accountingDoc().get()).data() ?? {}) as AccountingState;
  if (!tokenValid(state, t, now)) return NextResponse.json({ error: INVALID }, { status: 404 });

  const month = state.tokenMonth!;
  if (ibs === undefined && cbs === undefined) {
    const s = (await getStoreSettingsSnap()).data() ?? {};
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
  await saveAccountingRates(state, ibsN, cbsN, now, 'contabilidade');
  return NextResponse.json({ ok: true, mes: monthLabel(month), ibs: ibsN, cbs: cbsN });
}
