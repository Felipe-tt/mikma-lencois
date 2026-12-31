import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { certificateInfo } from '@/lib/nfe/certificate';
import { watchCertificate } from '@/lib/nfe/certificateWatch';
import { nfeConfigFrom, type NfeEnvironment } from '@/lib/nfe/config';
import { listOrdersByNfeStatus, nfeMarkerSince } from '@/lib/nfe/repository.server';
import { nfeRetryState } from '@/lib/nfe/retry';
import { issueNfe, nfeField, retryTransientNfe, syncNfe, warnStaleNfeErrors } from '@/lib/nfe/service';
import type { NfeRecord } from '@/lib/nfe/types';
import { ordersCollection } from '@/lib/orders/repository.server';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { logInfo } from '@/lib/platform/log';
import { getSettings } from '@/lib/settings/settings';

const PAID = new Set(['paid', 'preparing', 'shipped', 'delivered']);
const BACKLOG_MS = 3 * 24 * 60 * 60 * 1000;
const PAGE = 100;
/** Cada nota fala com a SEFAZ: o teto segura a rodada dentro do tempo do cron. */
const MAX_ISSUE_PER_RUN = 40;

function paidAtMs(order: FirebaseFirestore.DocumentData): number {
  const v = (order.payment as { paidAt?: unknown } | undefined)?.paidAt as
    { toMillis?: () => number } | Date | number | undefined;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  return typeof v?.toMillis === 'function' ? v.toMillis() : NaN;
}

/** Margem para pagamentos gravados por uma versão anterior durante o deploy. */
const MARKER_MARGIN_MS = 60 * 60 * 1000;

/**
 * Desde quando os pagamentos marcam nfePendente: gravado na primeira rodada
 * com a fila (mais uma margem). Antes disso vale a varredura da janela.
 */
async function markerSince(): Promise<number> {
  return nfeMarkerSince(() => Date.now() + MARKER_MARGIN_MS);
}

/**
 * GET /api/cron/nfe (a cada 10 min): consulta na SEFAZ as notas em
 * processamento (reenvia as que nunca chegaram) e, com a emissão automática
 * ligada, emite as dos pedidos pagos que ficaram sem nota e tenta de novo as
 * rejeitadas por falha passageira da SEFAZ ou paradas na consulta do
 * município do CEP fora do ar (com espera e teto).
 */
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  // Sem certificado importado, não há nota: nada a fazer.
  const certificate = await certificateInfo();
  if (!certificate) return NextResponse.json({ ok: true, skipped: 'sem certificado' });
  const settings = (await getSettings()) as unknown as Record<string, unknown>;
  const config = nfeConfigFrom(settings);
  const { expired, gapSince } = await watchCertificate(certificate, config.autoEmit);
  // Vencido: a SEFAZ nem responde. Os pedidos continuam na fila.
  if (expired) return NextResponse.json({ ok: true, skipped: 'certificado vencido' });

  const results = { synced: 0, issued: 0, retried: 0, errors: 0 };
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      results.errors++;
      console.error('[cron nfe]', err);
    }
  };

  for (const env of ['producao', 'homologacao'] as NfeEnvironment[]) {
    const pending = await listOrdersByNfeStatus(nfeField(env), 'processando', 50);
    for (const doc of pending.docs) {
      await run(async () => {
        await syncNfe(doc.id, env);
        results.synced++;
      });
    }
  }

  await run(async () => {
    await warnStaleNfeErrors();
  });

  if (config.autoEmit) {
    // Só pedidos pagos depois de ligar a emissão automática (e no máximo 3
    // dias): os anteriores podem já ter nota emitida por outro meio.
    const autoEmitSince = Date.parse(String(settings.nfeAutoEmitSince ?? '')) || Date.now();
    const since = Math.max(autoEmitSince, Date.now() - BACKLOG_MS);
    // Ficou sem certificado válido: a fila volta até os que esperavam por ele.
    const queueSince = Math.max(autoEmitSince, Math.min(since, (gapSince ?? Infinity) - BACKLOG_MS));
    const field = nfeField(config.environment);
    const orders = ordersCollection();
    let attempts = 0;
    const seen = new Set<string>();
    // Percorre a consulta em páginas. O teto vale para notas emitidas por
    // rodada; o resto fica para a próxima.
    const scan = async (base: FirebaseFirestore.Query, pendingMarker: boolean, onlyReleased = false) => {
      let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
      while (attempts < MAX_ISSUE_PER_RUN) {
        const page = await (last ? base.startAfter(last) : base).limit(PAGE).get();
        for (const doc of page.docs) {
          if (seen.has(doc.id)) continue;
          seen.add(doc.id);
          const order = doc.data();
          // Liberado pela equipe: só os que seguem na fila e foram pagos com a emissão ligada.
          if (onlyReleased && (order.nfePendente !== true || !(paidAtMs(order) >= autoEmitSince))) continue;
          // Peça nova de troca: a nota da troca sai junto com a de devolução, pelo painel.
          const excluded = !PAID.has(order.status as string) || order.troca;
          // Falha passageira (SEFAZ ou consulta do CEP), ainda abaixo do teto: fica na fila.
          const retry = nfeRetryState(order[field] as NfeRecord | undefined);
          // Cancelado, troca ou já com nota de produção: sai da fila de vez.
          if (pendingMarker && (excluded || (order.nfe && !retry))) {
            await run(() => doc.ref.update({ nfePendente: FieldValue.delete() }));
          }
          if (excluded || order.risk?.hold) continue;
          if (order[field] && retry !== 'agora') continue;
          if (attempts++ >= MAX_ISSUE_PER_RUN) break;
          if (retry) {
            await run(async () => {
              await retryTransientNfe(doc.id, config.environment);
              results.retried++;
            });
          } else {
            await run(async () => {
              await issueNfe(doc.id, config.environment, { by: 'cron' });
              results.issued++;
            });
          }
        }
        if (page.size < PAGE) break;
        last = page.docs[page.docs.length - 1];
      }
    };
    // Fila: pedidos marcados no pagamento (nfePendente) e ainda sem nota de
    // produção. Antes eram lidos todos os pagos dos 3 dias a cada 10 min.
    // Segurados (risk.hold) e falhas passageiras continuam na fila.
    await scan(
      orders
        .where('nfePendente', '==', true)
        .where('payment.paidAt', '>=', new Date(queueSince))
        .orderBy('payment.paidAt'),
      true,
    );
    // Segurado (risk.hold) liberado depois dos 3 dias: a consulta acima já
    // não o alcança pela data do pagamento. Lê pela data da liberação.
    await scan(orders.where('risk.releasedAt', '>=', new Date(Date.now() - BACKLOG_MS).toISOString()), true, true);
    // Pedidos pagos antes de existir a marca: varre a janela antiga só até
    // essa data, com os campos necessários. Some sozinho depois de 3 dias.
    const markerTime = await markerSince();
    if (since < markerTime) {
      await scan(
        orders
          .where('payment.paidAt', '>=', new Date(since))
          .where('payment.paidAt', '<', new Date(markerTime))
          .orderBy('payment.paidAt')
          .select(...new Set(['status', 'troca', 'risk.hold', 'nfe', field])),
        false,
      );
    }
  }

  logInfo('[cron nfe]', results);
  return NextResponse.json({ ok: true, ...results });
}
