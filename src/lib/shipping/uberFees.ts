// Conferência do custo real da corrida Uber depois da entrega.
import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { withInternalCosts, costsRef } from '@/lib/orders/internalCosts';
import type { InternalCosts } from '@/lib/orders/types';
import { recordShippingSpent } from '@/lib/shipping/shippingLedger';
import { uberGetDelivery } from '@/lib/shipping/uberDirect';

type DocRef = FirebaseFirestore.DocumentReference;

/**
 * Custo final da Uber. A corrida é cotada no despacho, mas o valor cobrado
 * pode mudar (espera, volta do pacote). Depois de concluída, lê o "fee" da
 * corrida e da volta e acerta a diferença no caixa de frete, uma vez cada.
 * Best-effort, nunca lança.
 */
export async function reconcileUberFees(orderRef: DocRef): Promise<void> {
  try {
    const costsDocRef = costsRef(orderRef);
    const [orderSnap, costsSnap] = await Promise.all([orderRef.get(), costsDocRef.get()]);
    const d = withInternalCosts(orderSnap.data()?.delivery, costsSnap.data() as InternalCosts | undefined);
    const sandbox = !!d.uberSandbox;
    const update: Record<string, unknown> = {};
    let extraSpent = 0;

    // Corrida entregue: uma conferência por corrida.
    const mainId = d.uberDirectDeliveryId as string | undefined;
    if (mainId && d.uberFeeCheckedFor !== mainId && d.uberLastStatus === 'delivered') {
      const main = await uberGetDelivery(mainId, sandbox);
      if (main.status === 'delivered' && typeof main.fee === 'number' && main.fee >= 0) {
        update.uberFinalFeeCents = main.fee;
        update.uberFeeCheckedFor = mainId;
        extraSpent += main.fee - (Number(d.shippingCostCents) || 0);
      }
    }
    // Volta do pacote concluída: a ida (devolvida) e a volta, uma vez.
    const ret = d.uberReturn;
    const returnFees: { feeCents?: number; fromFeeCents?: number } = {};
    if (ret?.id && ret.status === 'delivered' && typeof ret.feeCents !== 'number') {
      const back = await uberGetDelivery(ret.id, sandbox);
      if (typeof back.fee === 'number' && back.fee >= 0) {
        returnFees.feeCents = back.fee;
        extraSpent += back.fee;
        if (ret.fromDeliveryId) {
          const first = await uberGetDelivery(ret.fromDeliveryId, sandbox).catch(() => null);
          if (typeof first?.fee === 'number' && first.fee >= 0) {
            returnFees.fromFeeCents = first.fee;
            extraSpent += first.fee - (Number(ret.fromShippingCostCents) || 0);
          }
        }
      }
    }
    if (ret?.id && returnFees.feeCents !== undefined) update.uberReturnFees = { [ret.id]: returnFees };
    if (!Object.keys(update).length) return;
    // Webhook e sincronização podem rodar juntos: só grava (e soma no caixa)
    // quem ainda encontra a corrida sem conferência.
    const claimed = await adminDb.runTransaction(async tx => {
      const [o, c] = await Promise.all([tx.get(orderRef), tx.get(costsDocRef)]);
      const cur = withInternalCosts(o.data()?.delivery, c.data() as InternalCosts | undefined);
      if ('uberFeeCheckedFor' in update && cur.uberFeeCheckedFor === mainId) return false;
      if (
        'uberReturnFees' in update &&
        (cur.uberReturn?.id !== ret?.id || typeof cur.uberReturn?.feeCents === 'number')
      ) {
        return false;
      }
      // Custos ficam fora do pedido, que o cliente lê (lib/orders/internalCosts.ts).
      tx.set(costsDocRef, update, { merge: true });
      return true;
    });
    if (claimed && extraSpent !== 0) await recordShippingSpent(extraSpent);
  } catch (err) {
    console.warn(`[uber] custo final de ${orderRef.id} não conferido (best-effort):`, err);
  }
}
