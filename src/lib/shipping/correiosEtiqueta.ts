/**
 * Gera a etiqueta (pré-postagem) de um pedido pelo contrato dos Correios e
 * grava no pedido. Usado pelo botão do pedido e pelo lote da lista de
 * pedidos. Só servidor (Admin SDK).
 */
import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import { getSettings } from '@/lib/settings/settings';
import {
  buildPrePosting,
  cancelPrePosting,
  createPrePosting,
  CorreiosError,
  prePostingProblems,
  senderFrom,
  type PrePostingInfo,
} from '@/lib/shipping/correiosPrepostagem';
import { unitWeightKg } from '@/lib/shipping/shippingPricing';
import type { Order } from '@/types';

type OrderWithLabel = Order & {
  delivery: Order['delivery'] & { prePostagem?: PrePostingInfo; prePostagemLock?: number };
};

export async function loadOrder(orderId: string) {
  const ref = adminDb.collection('orders').doc(orderId);
  const snap = await ref.get();
  return { ref, order: snap.exists ? ({ id: snap.id, ...snap.data() } as OrderWithLabel) : null };
}

const ORDER_CHANGED =
  'O pedido não está mais em separação (foi cancelado ou atualizado por outra pessoa). Atualize a página.';

/**
 * Cria a etiqueta do pedido (ou devolve a que já existe). Lança
 * CorreiosError com a mensagem para o painel quando não dá.
 */
export async function generateLabel(orderId: string, withPickup: boolean): Promise<PrePostingInfo> {
  const { ref, order } = await loadOrder(orderId);
  if (!order) throw new CorreiosError('Pedido não encontrado', 404);
  if (order.delivery?.prePostagem) return order.delivery.prePostagem;
  if (order.status !== 'preparing') {
    throw new CorreiosError('Gere a etiqueta com o pedido em separação (clique em "Comecei a separar o pedido").', 409);
  }
  const settings = await getSettings();
  const blocked = shippingBlockReason(order, { nfeProducao: settings.nfeEnvironment === 'producao' });
  if (blocked) throw new CorreiosError(blocked, 409);

  const sender = senderFrom(settings);
  const problems = prePostingProblems(order, sender);
  if (problems.length) throw new CorreiosError(problems.join(' '), 400);

  // Peso pelo cadastro atual dos produtos (o mesmo usado no frete).
  const ids = [...new Set(order.items.map(i => i.productId))];
  const snaps = await Promise.all(ids.map(id => adminDb.collection('products').doc(id).get()));
  const weight = new Map(snaps.map(s => [s.id, unitWeightKg(s.get('weightKg'), settings.defaultItemWeightKg)]));
  const weightKg = order.items.reduce(
    (sum, i) => sum + (weight.get(i.productId) ?? unitWeightKg(undefined, settings.defaultItemWeightKg)) * i.quantity,
    0,
  );

  // Trava o pedido enquanto fala com os Correios: dois cliques (ou duas
  // pessoas, ou o lote junto com o botão do pedido) não geram duas
  // etiquetas. A trava vence em 1 minuto.
  const locked = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data() as OrderWithLabel;
    if (cur.delivery?.prePostagem) return 'existe';
    // Cancelado por outra pessoa entre a leitura de cima e a trava.
    if (cur.status !== 'preparing') return 'status';
    if ((cur.delivery?.prePostagemLock ?? 0) > Date.now() - 60_000) return 'gerando';
    tx.update(ref, { 'delivery.prePostagemLock': Date.now() });
    return 'ok';
  });
  if (locked === 'existe') {
    const pre = (await loadOrder(orderId)).order?.delivery?.prePostagem;
    if (pre) return pre;
  }
  if (locked === 'gerando') {
    throw new CorreiosError('A etiqueta deste pedido já está sendo gerada. Aguarde alguns segundos.', 409);
  }
  if (locked === 'status') throw new CorreiosError(ORDER_CHANGED, 409);

  let created: Awaited<ReturnType<typeof createPrePosting>>;
  try {
    created = await createPrePosting(buildPrePosting(order, sender, { weightKg, coleta: withPickup }));
  } catch (err) {
    await ref.update({ 'delivery.prePostagemLock': FieldValue.delete() }).catch(() => {});
    throw err;
  }
  const prePosting: PrePostingInfo = { ...created, coleta: withPickup, createdAt: new Date().toISOString() };
  // Grava só se o pedido ainda está em separação. Cancelado enquanto os
  // Correios respondiam, o cancelamento não viu etiqueta nenhuma para
  // cancelar: a etiqueta ficava num pedido cancelado e a coleta vinha buscar.
  const saved = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data() as OrderWithLabel | undefined;
    if (cur?.status !== 'preparing') {
      if (cur) tx.update(ref, { 'delivery.prePostagemLock': FieldValue.delete() });
      return false;
    }
    tx.update(ref, {
      'delivery.prePostagem': prePosting,
      'delivery.prePostagemLock': FieldValue.delete(),
      updatedAt: new Date().toISOString(),
    });
    return true;
  });
  if (saved) return prePosting;
  try {
    await cancelPrePosting(created.id);
  } catch (err) {
    console.error('[etiqueta] etiqueta de pedido que saiu da separação não foi cancelada:', err);
    throw new CorreiosError(
      `O pedido saiu da separação enquanto a etiqueta era gerada. Cancele a etiqueta ${created.codigoObjeto} no site dos Correios.`,
      409,
    );
  }
  throw new CorreiosError(ORDER_CHANGED, 409);
}
