import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { notifySeller } from '@/lib/push/notifySeller';

import { notifyCustomer } from './notifyCustomer';
import { returnCostsRef } from './returnCosts';

/**
 * Status da Uber na coleta de uma troca (o entregador busca na casa do
 * cliente e traz para a loja). Pura: diz o que gravar e quem avisar.
 */
export function pickupEffect(
  uberStatus: string,
  pickup: { coletadoEm?: string; entregueEm?: string; status?: string },
  now: string,
):
  | { tipo: 'nada' }
  | { tipo: 'atualiza'; campos: Record<string, string>; aviso?: 'chegou'; push?: string }
  | { tipo: 'cancelada'; push: string } {
  if (pickup.status === uberStatus || pickup.entregueEm) return { tipo: 'nada' };
  if (uberStatus === 'pickup_complete' || uberStatus === 'dropoff') {
    return pickup.coletadoEm
      ? { tipo: 'atualiza', campos: { status: uberStatus } }
      : {
          tipo: 'atualiza',
          campos: { status: uberStatus, coletadoEm: now },
          push: 'O entregador pegou o pacote da troca e está vindo para a loja.',
        };
  }
  if (uberStatus === 'delivered') {
    return {
      tipo: 'atualiza',
      campos: { status: uberStatus, entregueEm: now, ...(pickup.coletadoEm ? {} : { coletadoEm: now }) },
      aviso: 'chegou',
      push: 'O pacote da troca chegou na loja. Confira as peças e conclua.',
    };
  }
  if (uberStatus === 'canceled' || uberStatus === 'returned') {
    return {
      tipo: 'cancelada',
      push: 'A Uber cancelou a coleta da troca. Combine com o cliente e chame outro entregador.',
    };
  }
  return { tipo: 'atualiza', campos: { status: uberStatus } };
}

/**
 * Aplica o status numa troca, se a corrida for de coleta. Devolve false
 * quando a corrida não é de nenhuma troca (o webhook segue para pedidos).
 */
export async function applyPickupStatus(
  deliveryId: string,
  uberStatus: string,
  trackingUrl?: string,
): Promise<boolean> {
  const snap = await adminDb.collection('returns').where('coletaUber.deliveryId', '==', deliveryId).limit(1).get();
  if (snap.empty) return false;
  const ref = snap.docs[0].ref;
  const effect = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data();
    const pickup = cur?.coletaUber as
      { deliveryId?: string; coletadoEm?: string; entregueEm?: string; status?: string } | undefined;
    if (!pickup || pickup.deliveryId !== deliveryId) return { tipo: 'nada' as const };
    const e = pickupEffect(uberStatus, pickup, new Date().toISOString());
    if (e.tipo === 'atualiza') {
      const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
      for (const [k, v] of Object.entries(e.campos)) update[`coletaUber.${k}`] = v;
      if (trackingUrl) update['coletaUber.trackingUrl'] = trackingUrl;
      tx.update(ref, update);
    } else if (e.tipo === 'cancelada') {
      // A próxima chamada precisa de referência nova (a mesma devolveria a corrida cancelada).
      tx.update(ref, {
        coletaUber: FieldValue.delete(),
        'avisos.coleta': FieldValue.delete(),
        coletaTentativas: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
      // O custo da corrida cancelada sai junto (lib/returns/returnCosts.ts).
      tx.delete(returnCostsRef(ref));
    }
    return e;
  });
  if (effect.tipo !== 'nada') {
    if (effect.tipo === 'atualiza' && effect.aviso) await notifyCustomer(ref.id, effect.aviso);
    if (effect.push) {
      const orderId = String(snap.docs[0].get('orderId') ?? '');
      await notifySeller({
        title: `Troca #${orderId.slice(-8).toUpperCase()}`,
        body: effect.push,
        url: '/painel/trocas',
        data: { orderId, event: 'return_pickup' },
      });
    }
  }
  return true;
}
