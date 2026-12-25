import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { withPii } from '@/lib/platform/piiCrypto';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { avisarCliente } from '@/lib/returns/avisarCliente';
import { coletaComCustos, custosDaColeta, custosTrocaRef } from '@/lib/returns/custosTroca';
import type { ColetaUber } from '@/lib/returns/returnSteps';
import type { CustosTroca } from '@/lib/returns/types';
import { getSettings } from '@/lib/settings/settings';
import { onlyDigits } from '@/lib/shared/masks';
import { productWeights } from '@/lib/shipping/productWeights';
import { recordShippingSpent } from '@/lib/shipping/shippingLedger';
import {
  buildUberAddress,
  formatPhone,
  uberCancelDelivery,
  uberCreateDelivery,
  uberDirectConfigured,
  uberQuote,
  uberCreateRejectedStatus,
  uberErrorMessage,
  uberItemSize,
} from '@/lib/shipping/uberDirect';
import type { Order, ReturnRequest } from '@/types';

/**
 * Entregador da Uber para buscar as peças de uma troca na casa do cliente
 * e trazer para a loja (pedido que chegou pela Uber). Equipe.
 * POST: chama o entregador (depois de combinar o horário com o cliente).
 * DELETE: cancela, antes de o entregador pegar o pacote.
 * O andamento chega pelo webhook da Uber (uber-webhook), como na entrega.
 * Valor da corrida e modo de teste ficam em returns/{id}/interno/custos
 * (lib/returns/custosTroca.ts), que o cliente não lê.
 */
type Coleta = ColetaUber & { sandbox?: boolean; feeCents?: number; status?: string };
type Devolucao = ReturnRequest & {
  devolverPor?: string;
  coletaUber?: Coleta;
  coletaLock?: number;
  coletaTentativas?: number;
};

/** Coleta com o valor e o modo de teste dos custos internos (troca nova) ou dela mesma (antiga). */
async function comCustos(ref: DocumentReference, coleta: Coleta | undefined): Promise<Coleta | undefined> {
  if (!coleta) return undefined;
  const custos = (await custosTrocaRef(ref).get()).data() as CustosTroca | undefined;
  return coletaComCustos(coleta, custos);
}

const fail = (err: unknown) => {
  console.error('[coleta-uber]', err instanceof Error ? err.message : err);
  return NextResponse.json(
    { error: `Não foi possível chamar a Uber agora: ${uberErrorMessage(err)}. Tente de novo em instantes.` },
    { status: 502 },
  );
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'coleta-uber', who.uid, 10);
  if (limited) return limited;

  const ref = adminDb.collection('returns').doc(returnId);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Troca não encontrada' }, { status: 404 });
  const devolucao = { id: snap.id, ...snap.data() } as Devolucao;
  if (devolucao.devolverPor !== 'uber') {
    return NextResponse.json({ error: 'Esta troca não volta pela Uber.' }, { status: 409 });
  }
  if (devolucao.coletaUber) return NextResponse.json({ coletaUber: await comCustos(ref, devolucao.coletaUber) });
  if (devolucao.status !== 'aprovada') {
    return NextResponse.json({ error: 'Aprove a troca antes de chamar o entregador.' }, { status: 409 });
  }

  const settings = await getSettings();
  const sandbox = !!settings.uberDirectSandboxMode;
  if (!uberDirectConfigured(sandbox)) {
    return NextResponse.json({ error: 'A Uber ainda não está configurada na loja.' }, { status: 503 });
  }

  const order = {
    id: devolucao.orderId,
    ...(await adminDb.collection('orders').doc(devolucao.orderId).get()).data(),
  } as Order;
  const addr = order.address;
  if (!addr?.street || !addr?.number) {
    return NextResponse.json({ error: 'O pedido não tem o endereço completo do cliente.' }, { status: 400 });
  }
  if (!settings.storeAddress || !settings.storeNumber) {
    return NextResponse.json({ error: 'Falta o endereço da loja (Configurações > Loja).' }, { status: 400 });
  }
  const user = withPii((await adminDb.collection('users').doc(order.userId).get()).data());
  const phone = (user.phone as string | undefined) || '';
  if (onlyDigits(phone).length < 10) {
    return NextResponse.json(
      { error: 'O cliente não tem telefone cadastrado. O entregador precisa dele.' },
      { status: 400 },
    );
  }

  // Trava: dois cliques não chamam dois entregadores. Vence em 1 minuto.
  const tentativa = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data() as Devolucao;
    if (cur.coletaUber) return 'existe' as const;
    if ((cur.coletaLock ?? 0) > Date.now() - 60_000) return 'chamando' as const;
    // A referência da corrida só muda quando a anterior foi cancelada (pela
    // loja ou pela Uber) ou recusada pela Uber (4xx, ver o catch). Uma
    // tentativa que caiu sem resposta repete a mesma referência, para não
    // chamar um segundo entregador (e pagar duas vezes).
    const n = cur.coletaTentativas ?? 1;
    tx.update(ref, { coletaLock: Date.now(), coletaTentativas: n });
    return n;
  });
  if (tentativa === 'existe') {
    return NextResponse.json({ coletaUber: await comCustos(ref, (await ref.get()).get('coletaUber') as Coleta) });
  }
  if (tentativa === 'chamando') {
    return NextResponse.json(
      { error: 'O entregador já está sendo chamado. Aguarde alguns segundos.' },
      { status: 409 },
    );
  }

  try {
    const pickupAddress = buildUberAddress({
      street: addr.street,
      number: addr.number,
      complement: addr.complement,
      neighborhood: addr.neighborhood,
      city: addr.city ?? '',
      state: addr.state ?? '',
      zipCode: addr.cep ?? '',
    });
    const dropoffAddress = buildUberAddress({
      street: settings.storeAddress,
      number: settings.storeNumber,
      complement: settings.storeComplement,
      neighborhood: settings.storeNeighborhood,
      city: settings.storeCity ?? '',
      state: settings.storeState ?? '',
      zipCode: settings.originCep ?? '',
    });
    const quote = await uberQuote(pickupAddress, dropoffAddress, sandbox);
    const weights = await productWeights(devolucao.items.map(i => i.productId));
    const short = devolucao.orderId.slice(-8).toUpperCase();
    const created = await uberCreateDelivery(
      {
        // Referência única por tentativa: depois de um cancelamento, a
        // mesma chave devolveria a corrida cancelada.
        orderId: `troca-${returnId}-${tentativa}`,
        quoteId: quote.quoteId,
        pickupName: order.customerName || (user.name as string | undefined) || 'Cliente',
        pickupAddress,
        pickupPhoneNumber: formatPhone(phone),
        pickupNotes: `Buscar pacote de troca do pedido ${short} da ${settings.storeName || 'Mikma Lençóis'}.`,
        dropoffName: settings.storeName || 'Mikma Lençóis',
        dropoffAddress,
        dropoffPhoneNumber: formatPhone(settings.storePhone || ''),
        dropoffNotes: `Troca do pedido ${short}.`,
        manifestItems: devolucao.items.map(i => ({
          name: i.productName.slice(0, 80),
          quantity: i.quantity,
          ...uberItemSize(weights.get(i.productId)),
        })),
      },
      sandbox,
    );
    if (created.status === 'canceled' || created.status === 'returned') {
      // Referência de uma corrida já cancelada (de antes de a referência
      // passar a mudar só no cancelamento): avança e pede para tentar de novo.
      await ref.update({ coletaLock: FieldValue.delete(), coletaTentativas: FieldValue.increment(1) });
      return NextResponse.json(
        { error: 'A corrida anterior estava cancelada. Toque de novo para chamar o entregador.' },
        { status: 409 },
      );
    }
    const coletaUber: Coleta = {
      deliveryId: created.deliveryId,
      trackingUrl: created.trackingUrl,
      createdAt: new Date().toISOString(),
      status: created.status,
    };
    const batch = adminDb.batch();
    batch.update(ref, { coletaUber, coletaLock: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    batch.set(custosTrocaRef(ref), custosDaColeta(created.deliveryId, created.feeCents, sandbox));
    await batch.commit();
    try {
      await recordShippingSpent(created.feeCents);
    } catch (err) {
      console.warn('[coleta-uber] caixa de frete', err);
    }
    await avisarCliente(returnId, 'coleta');
    return NextResponse.json({ coletaUber: { ...coletaUber, sandbox, feeCents: created.feeCents } });
  } catch (err) {
    // Recusa clara da Uber (4xx): nada foi criado, a próxima chamada usa
    // referência nova. Sem resposta ou 5xx: pode ter sido criada, repete a mesma.
    const recusa = uberCreateRejectedStatus(err);
    await ref
      .update({ coletaLock: FieldValue.delete(), ...(recusa ? { coletaTentativas: FieldValue.increment(1) } : {}) })
      .catch(() => {});
    if (recusa === 409) {
      return NextResponse.json(
        {
          error:
            'A Uber diz que já existe uma corrida para esta troca. Confira no painel da Uber antes de chamar de novo.',
        },
        { status: 409 },
      );
    }
    return fail(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'coleta-uber', who.uid, 10);
  if (limited) return limited;
  const ref = adminDb.collection('returns').doc(returnId);
  const coleta = await comCustos(ref, (await ref.get()).get('coletaUber') as Coleta | undefined);
  if (!coleta) return NextResponse.json({ error: 'Nenhum entregador foi chamado para esta troca.' }, { status: 404 });
  if (coleta.coletadoEm) return NextResponse.json({ error: 'O entregador já pegou o pacote.' }, { status: 409 });
  try {
    await uberCancelDelivery(
      coleta.deliveryId,
      'customer_called_to_cancel',
      'Troca: coleta cancelada pela loja',
      !!coleta.sandbox,
    );
  } catch (err) {
    return fail(err);
  }
  // Novo entregador depois: o cliente precisa receber o aviso de novo.
  // Corrida cancelada: a próxima chamada usa uma referência nova.
  // O custo da corrida cancelada sai junto (a conta do caixa de frete
  // também não conta mais essa coleta).
  const batch = adminDb.batch();
  batch.update(ref, {
    coletaUber: FieldValue.delete(),
    'avisos.coleta': FieldValue.delete(),
    coletaTentativas: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.delete(custosTrocaRef(ref));
  await batch.commit();
  return NextResponse.json({ ok: true });
}
