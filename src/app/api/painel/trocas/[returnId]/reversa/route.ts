import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getUserSnap } from '@/lib/auth/repository.server';
import { getProductSnaps } from '@/lib/catalog/repository.server';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { readPii } from '@/lib/platform/piiCrypto';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { notifyCustomer } from '@/lib/returns/notifyCustomer';
import {
  clearReverseShipment,
  getReturnSnap,
  lockReverseShipment,
  releaseReverseShipmentLock,
  saveReverseShipment,
} from '@/lib/returns/repository.server';
import { daysToPost } from '@/lib/returns/returnSteps';
import { getSettings } from '@/lib/settings/settings';
import { cancelPrePosting, createPrePosting, CorreiosError, senderFrom } from '@/lib/shipping/correiosPrePosting';
import {
  buildReverseShipment,
  reverseShipmentProblems,
  type ReverseShipmentInfo,
} from '@/lib/shipping/correiosReverse';
import { unitWeightKg } from '@/lib/shipping/shippingPricing';
import type { Order, ReturnRequest } from '@/types';

/**
 * Código de devolução dos Correios para uma troca ou devolução (equipe).
 * POST: gera a pré-postagem reversa (o cliente posta de graça em qualquer
 *   agência; os Correios mandam o código por e-mail para ele). Uma por troca.
 * DELETE: cancela o código, antes de o cliente postar.
 */
type ReturnDoc = ReturnRequest & { reversa?: ReverseShipmentInfo; reversaLock?: number };

const fail = (err: unknown) => {
  if (err instanceof CorreiosError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('[reversa]', err);
  return NextResponse.json({ error: 'Não foi possível falar com os Correios agora. Tente de novo.' }, { status: 502 });
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'reversa', who.uid, 20);
  if (limited) return limited;

  const snap = await getReturnSnap(returnId);
  if (!snap.exists) return NextResponse.json({ error: 'Troca não encontrada' }, { status: 404 });
  const returnDoc = { id: snap.id, ...snap.data() } as ReturnDoc;
  if (returnDoc.reversa) return NextResponse.json({ reversa: returnDoc.reversa });
  if (returnDoc.status !== 'aprovada') {
    return NextResponse.json({ error: 'Aprove a troca antes de gerar o código de devolução.' }, { status: 409 });
  }

  const orderSnap = await getOrderSnap(returnDoc.orderId);
  if (!orderSnap.exists) return NextResponse.json({ error: 'Pedido da troca não encontrado' }, { status: 404 });
  const order = { id: orderSnap.id, ...orderSnap.data() } as Order;
  const userData = (await getUserSnap(order.userId)).data();
  const pii = readPii(userData);
  const customer = {
    nome: order.customerName || (userData?.name as string | undefined) || returnDoc.customerName || '',
    cpf: pii.cpf,
    telefone: pii.phone,
    email: order.customerEmail || (userData?.email as string | undefined) || '',
    endereco: order.address,
  };
  const settings = await getSettings();
  const store = senderFrom(settings);
  const problems = reverseShipmentProblems(customer, store);
  if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 400 });

  const ids = [...new Set(returnDoc.items.map(i => i.productId))];
  const snaps = await getProductSnaps(ids);
  const weight = new Map(snaps.map(s => [s.id, unitWeightKg(s.get('weightKg'), settings.defaultItemWeightKg)]));
  const weightKg = returnDoc.items.reduce(
    (sum, i) => sum + (weight.get(i.productId) ?? unitWeightKg(undefined, settings.defaultItemWeightKg)) * i.quantity,
    0,
  );

  // Trava: dois cliques não geram dois códigos. Vence em 1 minuto.
  const locked = await lockReverseShipment(returnId);
  if (locked === 'existe') return NextResponse.json({ reversa: (await getReturnSnap(returnId)).get('reversa') });
  if (locked === 'gerando') {
    return NextResponse.json({ error: 'O código já está sendo gerado. Aguarde alguns segundos.' }, { status: 409 });
  }

  try {
    const { body, validade } = buildReverseShipment(returnDoc, order, customer, store, { weightKg });
    const created = await createPrePosting(body);
    const reversa: ReverseShipmentInfo = { ...created, validade, createdAt: new Date().toISOString() };
    await saveReverseShipment(returnId, reversa);
    // Os Correios também mandam o código, mas sem dizer de qual loja nem
    // até quando; o nosso e-mail explica o passo a passo.
    await notifyCustomer(returnId, 'codigo');
    return NextResponse.json({ reversa });
  } catch (err) {
    await releaseReverseShipmentLock(returnId).catch(() => {});
    return fail(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'reversa', who.uid, 20);
  if (limited) return limited;
  const reverseShipment = (await getReturnSnap(returnId)).get('reversa') as ReverseShipmentInfo | undefined;
  if (!reverseShipment) return NextResponse.json({ error: 'Esta troca não tem código de devolução.' }, { status: 404 });
  if (reverseShipment.entregueEm) {
    return NextResponse.json({ error: 'O pacote já voltou para a loja.' }, { status: 409 });
  }
  try {
    // Vencido sem postar: os Correios podem recusar o cancelamento, e a loja
    // ficava sem como gerar outro.
    const expired = !reverseShipment.postadoEm && daysToPost(reverseShipment.validade) < 0;
    await cancelPrePosting(reverseShipment.id).catch(err => {
      if (!expired) throw err;
    });
    // Código novo depois: o cliente precisa receber o e-mail de novo.
    await clearReverseShipment(returnId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
