import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSettings } from '@/lib/settings';
import { nfeConfigFrom, type NfeEnvironment } from '@/lib/nfe/config';
import { issueNfe, nfeField, syncNfe, warnStaleNfeErrors } from '@/lib/nfe/service';
import { certificateInfo } from '@/lib/nfe/certificate';
import { cronUnauthorized } from '@/lib/cronAuth';

const PAID = new Set(['paid', 'preparing', 'shipped', 'delivered']);
const BACKLOG_MS = 3 * 24 * 60 * 60 * 1000;
const PAGE = 100;
/** Cada nota fala com a SEFAZ: o teto segura a rodada dentro do tempo do cron. */
const MAX_ISSUE_PER_RUN = 40;

/**
 * GET /api/cron/nfe (a cada 10 min): consulta na SEFAZ as notas em
 * processamento (reenvia as que nunca chegaram) e, com a emissão automática
 * ligada, emite as dos pedidos pagos que ficaram sem nota.
 */
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  // Sem certificado importado, não há nota: nada a fazer.
  if (!(await certificateInfo())) return NextResponse.json({ ok: true, skipped: 'sem certificado' });

  const results = { synced: 0, issued: 0, errors: 0 };
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (err) { results.errors++; console.error('[cron nfe]', err); }
  };

  for (const env of ['producao', 'homologacao'] as NfeEnvironment[]) {
    const pending = await adminDb.collection('orders').where(`${nfeField(env)}.status`, '==', 'processando').limit(50).get();
    for (const doc of pending.docs) await run(async () => { await syncNfe(doc.id, env); results.synced++; });
  }

  await run(async () => { await warnStaleNfeErrors(); });

  const settings = await getSettings() as unknown as Record<string, unknown>;
  const config = nfeConfigFrom(settings);
  if (config.autoEmit) {
    // Só pedidos pagos depois de ligar a emissão automática (e no máximo 3
    // dias): os anteriores podem já ter nota emitida por outro meio.
    const since = Math.max(Date.parse(String(settings.nfeAutoEmitSince ?? '')) || Date.now(), Date.now() - BACKLOG_MS);
    const field = nfeField(config.environment);
    // Percorre todos os pagos da janela, em páginas. Antes eram só os 100
    // primeiros (os mais antigos, quase todos já com nota): com mais de 100
    // pagos em 3 dias, os novos esperavam horas ou dias pela nota. O teto
    // vale para notas emitidas por rodada; o resto fica para a próxima.
    const base = adminDb.collection('orders').where('payment.paidAt', '>=', new Date(since)).orderBy('payment.paidAt');
    let attempts = 0;
    let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    while (attempts < MAX_ISSUE_PER_RUN) {
      const page = await (last ? base.startAfter(last) : base).limit(PAGE).get();
      for (const doc of page.docs) {
        const order = doc.data();
        // Peça nova de troca: a nota da troca sai junto com a de devolução, pelo painel.
        if (!PAID.has(order.status as string) || order[field] || order.risk?.hold || order.troca) continue;
        if (attempts++ >= MAX_ISSUE_PER_RUN) break;
        await run(async () => { await issueNfe(doc.id, config.environment, { by: 'cron' }); results.issued++; });
      }
      if (page.size < PAGE) break;
      last = page.docs[page.docs.length - 1];
    }
  }

  console.log('[cron nfe]', results);
  return NextResponse.json({ ok: true, ...results });
}
