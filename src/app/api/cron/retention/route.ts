import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { archiveInventoryHistory } from '@/lib/inventory/inventoryHistoryArchive';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { saveOpsRun } from '@/lib/platform/repository.server';
import { runRetention } from '@/lib/platform/retention';
import { storageFiles } from '@/lib/platform/storageFiles';
import { recomputeShippingLedger } from '@/lib/shipping/shippingLedger';
import { retryPendingUberProofs } from '@/lib/shipping/uberProof';

// Prazos de retenção da LGPD (ver lib/platform/retention.ts). Uma vez por dia, pelo
// Worker de rotinas (workers/cron/schedule.mjs).
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  const now = new Date();
  // Falha na retenção não pula as tarefas seguintes (cada uma é à parte);
  // a resposta sai 500 no fim para o agendador acusar.
  let retentionError = false;
  let taskError = false;
  const result = await runRetention(adminDb, adminAuth, now, storageFiles()).catch(err => {
    console.error('[retention] prazos da LGPD', err);
    retentionError = true;
    return {};
  });
  // Histórico de estoque antigo sai do item (teto de 1 MB por documento).
  let inventoryHistoryArchived = 0;
  try {
    inventoryHistoryArchived = await archiveInventoryHistory(adminDb, now);
  } catch (err) {
    taskError = true;
    console.error('[retention] arquivo do histórico de estoque', err);
  }
  // Comprovantes de entrega Uber que não foram copiados na hora.
  let uberProofsSaved = 0;
  try {
    uberProofsSaved = await retryPendingUberProofs(adminDb);
  } catch (err) {
    taskError = true;
    console.error('[retention] comprovantes da Uber', err);
  }
  // Caixa de frete refeito dos pedidos: o painel lê o saldo gravado, e
  // pedido apagado direto no banco só sai da conta aqui.
  let shippingLedgerRecomputed = false;
  try {
    await recomputeShippingLedger();
    shippingLedgerRecomputed = true;
  } catch (err) {
    taskError = true;
    console.error('[retention] caixa de frete', err);
  }
  // Rodada completa: a conferência diária (scripts/correios-site-check.mjs)
  // acusa quando passa de dois dias sem uma. Antes ela podia parar calada.
  if (!retentionError && !taskError) {
    await saveOpsRun('retention-run', { lastRunAt: now.toISOString() }).catch(err =>
      console.error('[retention] registro da rodada', err),
    );
  }
  return NextResponse.json(
    { ok: !retentionError, ...result, inventoryHistoryArchived, uberProofsSaved, shippingLedgerRecomputed },
    { status: retentionError ? 500 : 200 },
  );
}
