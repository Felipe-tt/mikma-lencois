import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Acesso direto ao banco dos emuladores, para o teste conferir o que ficou
 * gravado e arrumar o cenário. (firebase-admin/auth não carrega dentro do
 * Playwright: o uid vem sempre do cadastro em `users`.)
 */
const app = () => getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-mikma' });
export const db = () => getFirestore(app());

async function uidOf(email: string): Promise<string | undefined> {
  const user = await db().collection('users').where('email', '==', email).limit(1).get();
  return user.docs[0]?.id;
}

/** Outro teste já criou a passkey da conta em outro navegador: começa do zero. */
export async function forgetPasskeys(email: string) {
  const uid = await uidOf(email);
  if (!uid) return;
  const snap = await db().collection('passkeys').where('uid', '==', uid).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
}

/**
 * Sem login confiável da conta (trusted_logins). O Firebase marca o login em
 * segundos (auth_time) e a marca de confiança é por conta e segundo: a que um
 * teste deixou valeria para o "entrar direto" do teste seguinte, se ele
 * caísse no mesmo segundo.
 */
export async function forgetTrustedLogins(email: string) {
  const uid = await uidOf(email);
  if (!uid) return;
  const snap = await db().collection('trusted_logins').where('uid', '==', uid).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
}

/** Carrinho vazio: uma tentativa anterior do mesmo teste pode ter deixado item. */
export async function emptyCart(email: string) {
  const uid = await uidOf(email);
  if (uid) {
    await db().collection('carts').doc(uid).set({ items: [], couponCode: null, updatedAt: new Date().toISOString() });
  }
}

/** SKUs (e quantidades) no carrinho da conta. */
export async function cartOf(email: string): Promise<Array<{ sku: string; quantity: number }>> {
  const uid = await uidOf(email);
  if (!uid) return [];
  return (
    ((await db().collection('carts').doc(uid).get()).get('items') as
      Array<{ sku: string; quantity: number }> | undefined) ?? []
  );
}

export interface StoredOrder {
  status?: string;
  userId?: string;
  totalCents?: number;
  shippingCents?: number;
  selectedShipping?: { carrier?: string; label?: string; priceCents?: number; estimatedDays?: number };
  delivery?: {
    carrier?: string;
    priceCents?: number;
    realPriceCents?: number;
    trackingCode?: string;
    shippingCostCents?: number;
    prePostagem?: { id?: string; codigoObjeto?: string; coleta?: boolean };
  };
  timeline?: Array<{ status: string; note?: string }>;
  troca?: { returnId?: string; origemOrderId?: string; aguardandoPecas?: boolean };
  payment?: {
    refundStatus?: string;
    duplicateTxIds?: string[];
    duplicateRefundedTxIds?: string[];
    duplicateCents?: Record<string, number>;
  };
  items?: Array<{ sku: string; quantity: number }>;
  restockPending?: boolean;
  replacedBy?: string;
}

/** Quantidade em estoque (sem reservas) de um SKU. */
export async function stockOf(sku: string): Promise<number> {
  return ((await db().collection('inventory').doc(sku).get()).get('quantity') as number | undefined) ?? 0;
}

/**
 * Pedido com os custos internos (orders/{id}/interno/custos) de volta em
 * delivery e as notas da equipe no histórico, como o painel vê. rawOrder:
 * só o documento que o cliente lê.
 */
export async function readOrder(id: string): Promise<StoredOrder> {
  const ref = db().collection('orders').doc(id);
  const [order, custos] = await Promise.all([ref.get(), ref.collection('interno').doc('custos').get()]);
  const data = (order.data() ?? {}) as StoredOrder;
  const { timeline: notas, ...c } = (custos.data() ?? {}) as {
    realPriceCents?: number;
    shippingCostCents?: number;
    timeline?: StoredOrder['timeline'];
  };
  const timeline = notas?.length ? [...(data.timeline ?? []), ...notas] : data.timeline;
  return {
    ...data,
    ...(timeline ? { timeline } : {}),
    ...(data.delivery ? { delivery: { ...data.delivery, ...c } } : {}),
  };
}

export async function rawOrder(id: string): Promise<StoredOrder> {
  return ((await db().collection('orders').doc(id).get()).data() ?? {}) as StoredOrder;
}
