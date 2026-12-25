import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getUserSnap } from '@/lib/auth/repository.server';
import { notifyOrderRefunded } from '@/lib/email/cancelledEmail';
import { getPixTransfer, refundCharge, sendPixTransfer } from '@/lib/payments/abacatepayApi';
import { logPaymentError } from '@/lib/payments/paymentError';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { readPii } from '@/lib/platform/piiCrypto';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { pixOutFee } from '@/lib/returns/refund';
import {
  claimReturnRefund,
  finishReturnRefund,
  markReturnPixFailed,
  releaseReturnRefund,
  returnDoc,
  type ReturnRefund as Estorno,
} from '@/lib/returns/repository.server';
import { returnRefundSchema } from '@/lib/returns/schema';
import { getStoreSettingsSnap, mergeStoreSettings } from '@/lib/settings/repository.server';
import { onlyDigits } from '@/lib/shared/masks';
import { staffName } from '@/lib/staff/staffName';
import { formatCurrency } from '@/lib/utils/format';

/**
 * Dinheiro de uma devolução (ou da sobra de uma troca por peça mais barata),
 * só depois de a equipe confirmar que as peças chegaram (troca concluída).
 *
 * POST modo "abacatepay": a AbacatePay devolve sozinha.
 *  - Pedido todo devolvido e pago pela AbacatePay: estorno da cobrança.
 *  - Parte do pedido, sobra de troca ou pedido pago por fora: PIX da loja
 *    para a chave CPF do cliente (o estorno da AbacatePay é só do total).
 * POST modo "fora": a equipe já devolveu por conta própria e só registra.
 * GET: confere se o PIX enviado não foi recusado depois pelo banco.
 */
/** Linha do histórico do pedido com o caminho do dinheiro de volta. */
function refundNote(via: string, valor: string, quem: string): string {
  if (via === 'abacatepay') return `Devolução: ${valor} estornados pela AbacatePay por ${quem}`;
  if (via === 'pix') return `Devolução: ${valor} enviados por PIX ao CPF do cliente pela AbacatePay (${quem})`;
  return `Devolução: ${valor} devolvidos por fora, registrado por ${quem}`;
}

async function staff(req: NextRequest): Promise<{ uid: string; quem: string } | NextResponse> {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  return { uid: decoded.uid, quem: await staffName(decoded) };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await staff(req);
  if (who instanceof NextResponse) return who;
  const { uid, quem } = who;
  const limited = await limitPerMinute(req, 'troca-estorno', uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, returnRefundSchema);
  if (!parsed.ok) return parsed.response;
  const { modo } = parsed.data;

  // Trava na própria devolução: dois cliques não mandam dois estornos.
  const claim = await claimReturnRefund(returnId, uid, modo);
  if ('error' in claim) return NextResponse.json({ error: claim.error }, { status: claim.status });
  const { d, order, valor, via, tentativa } = claim;
  const short = d.orderId.slice(-8).toUpperCase();
  const release = () => releaseReturnRefund(returnId, d.orderId, via);

  let extra: Partial<Estorno> = {};
  if (via === 'abacatepay' && claim.cobranca?.ok) {
    const c = claim.cobranca;
    const result = await refundCharge(c.kind, c.chargeId, `Devolução do pedido #${short}`, c.sandbox);
    if (!result.ok) {
      if (result.status === 0) {
        return NextResponse.json(
          {
            error:
              'A AbacatePay não respondeu. O estorno pode ter sido feito: confira em alguns minutos antes de tentar de novo.',
          },
          { status: 504 },
        );
      }
      await release();
      if (result.status === 401) {
        return NextResponse.json(
          { error: 'A chave da AbacatePay não tem permissão de estorno. Ative a permissão de reembolso na chave.' },
          { status: 502 },
        );
      }
      logPaymentError('estorno', result.status, result.error);
      return NextResponse.json(
        { error: 'O estorno não foi aceito agora. Tente de novo daqui a pouco ou devolva por fora e registre.' },
        { status: 502 },
      );
    }
    extra = { transferId: result.data.id };
  }

  if (via === 'pix') {
    const cpf = onlyDigits(readPii(order.userId ? (await getUserSnap(order.userId)).data() : undefined).cpf);
    if (cpf.length !== 11) {
      await release();
      return NextResponse.json(
        { error: 'O cliente não tem CPF cadastrado para receber o PIX. Devolva por fora e registre.' },
        { status: 400 },
      );
    }
    // A taxa do PIX sai do valor enviado: soma a taxa para o cliente receber o valor cheio.
    // Tabela da AbacatePay: PIX de saída R$ 0,80 (corrigida sozinha se a cobrança vier diferente).
    const fee = pixOutFee((await getStoreSettingsSnap()).get('abacatePixFeeCents'));
    const sandbox = !!(order.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;
    const result = await sendPixTransfer(
      {
        amount: Math.max(100, valor.cents + fee),
        externalId: `devolucao-${returnId}-${tentativa}`,
        description: `Devolucao pedido ${short}`,
        cpf,
      },
      sandbox,
    );
    if (!result.ok) {
      if (result.status === 0) {
        return NextResponse.json(
          {
            error:
              'A AbacatePay não respondeu. O PIX pode ter saído: confira em alguns minutos antes de tentar de novo.',
          },
          { status: 504 },
        );
      }
      await release();
      if (result.status === 429) {
        return NextResponse.json(
          { error: 'A AbacatePay envia um PIX a cada 30 segundos. Tente de novo em instantes.' },
          { status: 429 },
        );
      }
      logPaymentError('estorno-pix', result.status, result.error);
      return NextResponse.json(
        {
          error:
            'O PIX para o cliente não foi enviado. Se o CPF do cliente não tiver chave PIX, devolva por fora e registre.',
        },
        { status: 502 },
      );
    }
    if (result.data.status === 'FAILED') {
      await release();
      return NextResponse.json(
        { error: 'O banco recusou o PIX para o CPF do cliente (sem chave PIX?). Devolva por fora e registre.' },
        { status: 502 },
      );
    }
    // Aprende a taxa cobrada para as próximas devoluções.
    if (result.data.platformFee !== fee && pixOutFee(result.data.platformFee) === result.data.platformFee) {
      await mergeStoreSettings({ abacatePixFeeCents: result.data.platformFee }).catch(() => {});
    }
    extra = {
      transferId: result.data.id,
      ...(result.data.receiptUrl ? { receiptUrl: result.data.receiptUrl } : {}),
      sandbox,
    };
  }

  const at = new Date().toISOString();
  // O webhook do estorno pode ter fechado o pedido antes (e avisado o cliente).
  const notify = await finishReturnRefund({
    returnId,
    orderId: d.orderId,
    uid,
    cents: valor.cents,
    via,
    extra,
    at,
    note: refundNote(via, formatCurrency(valor.cents), quem),
  });
  if (notify) await notifyOrderRefunded(d.orderId, { ...order, totalCents: valor.cents }, via !== 'fora');
  // A equipe vê no sino e no celular quanto voltou para o cliente.
  let method = 'registrado como devolvido por fora';
  if (via === 'abacatepay') method = 'estorno pela AbacatePay';
  else if (via === 'pix') method = 'PIX no CPF do cliente';
  const msg = `${formatCurrency(valor.cents)} devolvidos ao cliente do pedido #${short} (${method})`;
  await notifyInApp({
    type: 'refund_done',
    message: msg,
    orderId: d.orderId,
    url: `/painel/pedidos/${d.orderId}`,
  }).catch(() => {});
  await notifySeller({
    title: `${formatCurrency(valor.cents)} devolvidos`,
    body: `Pedido #${short} · ${method}`,
    url: `/painel/pedidos/${d.orderId}`,
    data: { orderId: d.orderId, event: 'refund_done' },
  });
  return NextResponse.json({ ok: true, cents: valor.cents, via });
}

/** O PIX "COMPLETE" na criação pode virar "FAILED" depois: confere e avisa no painel. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await staff(req);
  if (who instanceof NextResponse) return who;
  const snap = await returnDoc(returnId).get();
  const e = snap.get('estorno') as Estorno | undefined;
  if (!e || e.via !== 'pix' || e.status !== 'feito' || !e.transferId) return NextResponse.json({ estorno: e ?? null });
  const r = await getPixTransfer(e.transferId, !!e.sandbox);
  if (r.ok && r.data.status === 'FAILED') {
    const failed: Estorno = {
      ...e,
      status: 'falhou',
      motivo: 'O banco recusou o PIX para o CPF do cliente. Devolva por fora e registre.',
    };
    // Transação: duas abas conferindo juntas descontavam o valor duas vezes
    // do pedido. Só quem ainda vê esta transferência como feita desconta.
    const current = await markReturnPixFailed(returnId, String(snap.get('orderId')), e, failed);
    return NextResponse.json({ estorno: current });
  }
  return NextResponse.json({ estorno: e });
}
