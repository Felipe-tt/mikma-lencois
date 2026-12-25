import 'server-only';

import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';

import { variantLabel } from '@/lib/catalog/variantLabel';
import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import {
  lostPiecesDeduction,
  EXIT_REASON_LABEL,
  newCode,
  type ExitReason,
  type Piece,
} from '@/lib/inventory/pieceCodes';
import { revalidateStock } from '@/lib/inventory/revalidateStock';
import { plural } from '@/lib/shared/plural';

/**
 * Operações das peças etiquetadas (ver lib/inventory/pieceCodes.ts). Cada uma roda numa
 * transação junto com o `inventory`: a peça muda de status e o número do
 * estoque anda junto, com a linha no histórico.
 */

export class PieceError extends Error {
  /** `code`: a tela pode perguntar e repetir (ver dispatchPieces). */
  constructor(
    message: string,
    readonly status = 409,
    readonly code?: string,
  ) {
    super(message);
  }
}

const piecesCollection = () => adminDb.collection('pecas');
/** Pedido pago ainda na loja: dá para conferir as peças do pacote. */
const PACKING_STATUSES = new Set(['paid', 'preparing']);
/** Valores por consulta 'in' do Firestore. */
const IN_MAX = 30;
const inventory = (sku: string) => adminDb.collection('inventory').doc(sku);
/** Campos do estoque que o inventário usa (sem o histórico, que é grande). */
const INVENTORY_FIELDS = ['productId', 'quantity', 'variant'];

/** Uma linha do histórico do estoque, no mesmo formato do painel. */
function log(type: 'in' | 'out', quantity: number, reason: string, by: string, date: string, saleId: string) {
  return { type, quantity, reason, date, by, saleId };
}

interface ProductInfo {
  nome: string;
  cores: Map<string, string>;
}

/** Nome do produto e o nome de cada cor como foi cadastrado (o estoque só guarda o código da cor). */
async function loadProductInfo(productId: string): Promise<ProductInfo> {
  const data = productId ? (await adminDb.collection('products').doc(productId).get()).data() : undefined;
  const productName = typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : 'Produto';
  const colorNames = new Map<string, string>();
  for (const v of (data?.variants ?? []) as Array<{ id?: string; colorName?: string }>) {
    if (v.id && v.colorName) colorNames.set(v.id, v.colorName);
  }
  return { nome: productName, cores: colorNames };
}

function pieceVariantLabel(
  variant: { id?: string; size?: string; fabric?: string; color?: string; colorName?: string } | undefined,
  info: ProductInfo,
): string {
  const v = variant ?? {};
  return variantLabel({ ...v, colorName: v.colorName ?? (v.id ? info.cores.get(v.id) : undefined) });
}

/**
 * Entrada de peças com etiqueta.
 * - `existente: false`: chegaram peças novas. Cria os códigos e soma no
 *   estoque.
 * - `existente: true`: etiqueta o que já está na loja. Não mexe no número,
 *   só limita a quantidade ao que ainda está sem etiqueta.
 */
export async function receivePieces(sku: string, quantity: number, existing: boolean, by: string): Promise<Piece[]> {
  const invRef = inventory(sku);
  const inv = await invRef.get();
  if (!inv.exists) throw new PieceError('Variação não encontrada no estoque.', 404);
  const data = inv.data()!;
  const productId = String(data.productId ?? '');
  const info = await loadProductInfo(productId);
  const productLabel = info.nome;
  const variantText = pieceVariantLabel(data.variant, info);
  const at = new Date().toISOString();
  const batch = newCode();
  // Peças de pedidos pagos ainda na prateleira também levam etiqueta.
  const paid = existing ? ((await paidOnShelf([sku])).get(sku) ?? 0) : 0;

  const created = await adminDb.runTransaction(async tx => {
    const current = await tx.get(invRef);
    if (!current.exists) throw new PieceError('Variação não encontrada no estoque.', 404);
    if (existing) {
      const inStore = Math.max(0, Number(current.data()!.quantity) || 0) + paid;
      const labeled = (
        await tx.get(piecesCollection().where('sku', '==', sku).where('status', '==', 'estoque').select())
      ).size;
      const missingCount = inStore - labeled;
      if (missingCount <= 0) throw new PieceError('Todas as peças desta variação no estoque já têm etiqueta.');
      if (quantity > missingCount) {
        throw new PieceError(
          `Só ${missingCount} peça${missingCount === 1 ? '' : 's'} desta variação ainda sem etiqueta.`,
        );
      }
    }
    const newPieces: Piece[] = Array.from({ length: quantity }, () => ({
      codigo: newCode(),
      sku,
      productId,
      produto: productLabel,
      variacao: variantText,
      status: 'estoque',
      entrada: { em: at, por: by, lote: batch, existente: existing },
    }));
    // tx.create falha se o código já existir (chance desprezível): a
    // transação inteira volta e nada fica pela metade.
    for (const p of newPieces) tx.create(piecesCollection().doc(p.codigo), p);
    if (!existing) {
      tx.update(invRef, {
        quantity: FieldValue.increment(quantity),
        history: FieldValue.arrayUnion(log('in', quantity, 'Entrada com etiqueta', by, at, `lote-${batch}`)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return newPieces;
  });
  if (!existing) revalidateStock([productId]);
  return created;
}

export async function findPiece(code: string): Promise<Piece | null> {
  const snap = await piecesCollection().doc(code).get();
  return snap.exists ? (snap.data() as Piece) : null;
}

/** Peças na loja de uma variação, para reimprimir etiquetas. */
export async function piecesForVariant(sku: string, limit = 300): Promise<Piece[]> {
  const snap = await piecesCollection().where('sku', '==', sku).where('status', '==', 'estoque').limit(limit).get();
  return snap.docs.map(d => d.data() as Piece).sort((a, b) => a.entrada.em.localeCompare(b.entrada.em));
}

async function readPieces(tx: Transaction, codes: string[]): Promise<Array<{ ref: DocumentReference; peca: Piece }>> {
  const refs = codes.map(c => piecesCollection().doc(c));
  const snaps = await tx.getAll(...refs);
  return snaps.map((s, i) => {
    if (!s.exists) throw new PieceError(`Etiqueta ${codes[i]} não é desta loja.`, 404);
    return { ref: refs[i], peca: s.data() as Piece };
  });
}

function countBySku(list: Array<{ peca: Piece }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const { peca } of list) m.set(peca.sku, (m.get(peca.sku) ?? 0) + 1);
  return m;
}

/**
 * Por variação: peças de pedidos pagos ainda na loja que não foram bipadas
 * no pacote. Estão na prateleira (com etiqueta "no estoque"), mas o número
 * do estoque já não as conta, porque saíram quando o pagamento entrou.
 */
async function paidOnShelf(skus: string[]): Promise<Map<string, number>> {
  const wanted = new Set(skus);
  const m = new Map<string, number>();
  const orders = await adminDb
    .collection('orders')
    .where('status', 'in', [...PACKING_STATUSES])
    .select('items')
    .get();
  const openOrderIds: string[] = [];
  for (const o of orders.docs) {
    openOrderIds.push(o.id);
    for (const l of orderStockLines(o.data().items)) {
      if (wanted.has(l.sku)) m.set(l.sku, (m.get(l.sku) ?? 0) + l.quantity);
    }
  }
  // Só as peças dos pedidos abertos: a peça bipada fica com status
  // 'pedido' depois do envio, então ler todas as 'pedido' crescia com cada
  // venda da loja.
  for (let i = 0; i < openOrderIds.length; i += IN_MAX) {
    const scanned = await piecesCollection()
      .where('pedido.orderId', 'in', openOrderIds.slice(i, i + IN_MAX))
      .select('sku', 'status')
      .get();
    for (const d of scanned.docs) {
      const p = d.data() as Pick<Piece, 'sku' | 'status'>;
      if (p.status === 'pedido' && wanted.has(p.sku)) m.set(p.sku, Math.max(0, (m.get(p.sku) ?? 0) - 1));
    }
  }
  return m;
}

/**
 * Saída de peças pelo leitor (venda no balcão, defeito, brinde). Todas ou
 * nenhuma: se uma já saiu, nada muda e a resposta diz qual.
 *
 * Venda e brinde conferem o disponível (o número menos o reservado por
 * pedidos aguardando pagamento): a peça além disso é de outro cliente, e
 * só sai com `confirmado`. O número nunca desce abaixo de zero; as peças
 * que não desceram ficam marcadas (`semBaixa`) para o desfazer não somar.
 */
export async function dispatchPieces(
  codes: string[],
  reasonId: ExitReason,
  by: string,
  confirmed = false,
): Promise<{ saleId: string }> {
  const at = new Date().toISOString();
  const saleId = `pecas-${newCode()}`;
  const reason = EXIT_REASON_LABEL[reasonId];
  const moved = await adminDb.runTransaction(async tx => {
    const list = await readPieces(tx, codes);
    const notInStock = list.find(l => l.peca.status !== 'estoque');
    if (notInStock) throw new PieceError(`A peça ${notInStock.peca.codigo} já saiu do estoque.`);
    const skus = countBySku(list);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    const toDeduct = new Map<string, number>();
    invSnaps.forEach((snap, i) => {
      const sku = invRefs[i].id;
      const n = skus.get(sku)!;
      const current = snap.exists ? Math.max(0, Number(snap.data()!.quantity) || 0) : 0;
      const reserved = snap.exists ? Math.max(0, Number(snap.data()!.reserved) || 0) : 0;
      if (snap.exists && reasonId !== 'defeito' && !confirmed && n > current - reserved) {
        const piece = list.find(l => l.peca.sku === sku)!.peca;
        const available = Math.max(0, current - reserved);
        throw new PieceError(
          `O estoque de ${piece.produto} (${piece.variacao}) tem ${plural(available, 'peça livre', 'peças livres')} para venda: as outras são de pedidos do site, ou o número está desatualizado.`,
          409,
          'reservada',
        );
      }
      toDeduct.set(sku, Math.min(n, current));
    });
    const used = new Map<string, number>();
    for (const { ref, peca } of list) {
      const u = used.get(peca.sku) ?? 0;
      used.set(peca.sku, u + 1);
      const noDeduction = u >= (toDeduct.get(peca.sku) ?? 0);
      tx.update(ref, {
        status: 'saida',
        saida: { motivo: reasonId, em: at, por: by, ...(noDeduction ? { semBaixa: true } : {}) },
      });
    }
    invSnaps.forEach((snap, i) => {
      const d = toDeduct.get(invRefs[i].id) ?? 0;
      if (!snap.exists || d === 0) return;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(-d),
        history: FieldValue.arrayUnion(log('out', d, reason, by, at, saleId)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return list;
  });
  revalidateStock(moved.map(l => l.peca.productId));
  return { saleId };
}

/**
 * Inventário: peças que não apareceram na prateleira saem do estoque como
 * perdidas. O número só desce pelo que ele ainda contava: uma etiqueta que
 * sobrou de pedido enviado sem bipar já tinha saído na venda, e descontar
 * de novo deixaria o estoque abaixo do real. As que não baixam o número
 * ficam marcadas (`semBaixa`) para, se aparecerem, também não somarem.
 */
export async function markPiecesLost(codes: string[], by: string): Promise<{ baixa: number }> {
  const at = new Date().toISOString();
  const saleId = `inventario-${newCode()}`;
  const preview = await adminDb.getAll(...codes.map(c => piecesCollection().doc(c)));
  const previewSkus = [...new Set(preview.filter(s => s.exists).map(s => (s.data() as Piece).sku))];
  const paid = await paidOnShelf(previewSkus);
  let deducted = 0;
  const moved = await adminDb.runTransaction(async tx => {
    deducted = 0;
    const list = await readPieces(tx, codes);
    const notInStock = list.find(l => l.peca.status !== 'estoque');
    if (notInStock) throw new PieceError(`A peça ${notInStock.peca.codigo} não está mais no estoque. Confira de novo.`);
    const skus = countBySku(list);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    const labeled = await Promise.all(
      [...skus.keys()].map(
        async sku =>
          (await tx.get(piecesCollection().where('sku', '==', sku).where('status', '==', 'estoque').select())).size,
      ),
    );
    const toDeduct = new Map<string, number>();
    invSnaps.forEach((snap, i) => {
      const sku = invRefs[i].id;
      const n = skus.get(sku)!;
      const quantity = snap.exists ? Math.max(0, Number(snap.data()!.quantity) || 0) : 0;
      const d = lostPiecesDeduction({
        perdidas: n,
        quantidade: quantity,
        etiquetadas: labeled[i],
        pagas: paid.get(sku) ?? 0,
      });
      toDeduct.set(sku, d);
      if (!snap.exists || d === 0) return;
      deducted += d;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(-d),
        history: FieldValue.arrayUnion(log('out', d, EXIT_REASON_LABEL.perdida, by, at, saleId)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    const used = new Map<string, number>();
    for (const { ref, peca } of list) {
      const u = used.get(peca.sku) ?? 0;
      used.set(peca.sku, u + 1);
      const noDeduction = u >= (toDeduct.get(peca.sku) ?? 0);
      tx.update(ref, {
        status: 'saida',
        saida: { motivo: 'perdida', em: at, por: by, ...(noDeduction ? { semBaixa: true } : {}) },
      });
    }
    return list;
  });
  if (deducted > 0) revalidateStock(moved.map(l => l.peca.productId));
  return { baixa: deducted };
}

/** Prazo para desfazer uma saída bipada por engano. */
const UNDO_WINDOW_MS = 30 * 60_000;

/**
 * Volta para o estoque peças que saíram por engano há pouco (até 30 min) ou
 * que o inventário deu como perdidas e apareceram (a qualquer hora).
 */
export async function undoDispatch(codes: string[], by: string, now = Date.now()): Promise<void> {
  const timestamp = new Date(now).toISOString();
  const moved = await adminDb.runTransaction(async tx => {
    const list = await readPieces(tx, codes);
    for (const { peca } of list) {
      if (peca.status !== 'saida' || !peca.saida) {
        throw new PieceError(`A peça ${peca.codigo} não está numa saída que dê para desfazer.`);
      }
      if (peca.saida.motivo !== 'perdida' && now - Date.parse(peca.saida.em) > UNDO_WINDOW_MS) {
        throw new PieceError(`A saída da peça ${peca.codigo} foi há mais de 30 minutos. Use a entrada de estoque.`);
      }
    }
    const found = list.every(l => l.peca.saida?.motivo === 'perdida');
    // Perdida que não tinha baixado o número volta sem somar (ver marcarPerdidas).
    const skus = countBySku(list.filter(l => !l.peca.saida?.semBaixa));
    const invRefs = [...skus.keys()].map(inventory);
    // Todas as leituras antes de qualquer gravação (regra das transações).
    const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
    for (const { ref } of list) tx.update(ref, { status: 'estoque', saida: FieldValue.delete() });
    invSnaps.forEach((snap, i) => {
      if (!snap.exists) return;
      const n = skus.get(invRefs[i].id)!;
      const reason = found ? 'Peça encontrada no inventário' : 'Desfeito: saída bipada por engano';
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(n),
        history: FieldValue.arrayUnion(log('in', n, reason, by, timestamp, `desfeito-${newCode()}`)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return list;
  });
  revalidateStock(moved.map(l => l.peca.productId));
}

/* ── Peças do pedido ──────────────────────────────────────────────────── */

export async function piecesForOrder(orderId: string): Promise<Piece[]> {
  const snap = await piecesCollection().where('pedido.orderId', '==', orderId).where('status', '==', 'pedido').get();
  return snap.docs.map(d => d.data() as Piece).sort((a, b) => (a.pedido?.em ?? '').localeCompare(b.pedido?.em ?? ''));
}

/**
 * Bipa uma peça para o pacote do pedido. Só aceita a variação certa e até a
 * quantidade comprada: é o que impede mandar o tamanho ou a cor errada. O
 * número do estoque não muda (já saiu quando o pagamento entrou).
 */
export async function linkPieceToOrder(orderId: string, code: string, by: string): Promise<Piece> {
  const at = new Date().toISOString();
  const orderRef = adminDb.collection('orders').doc(orderId);
  return adminDb.runTransaction(async tx => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new PieceError('Pedido não encontrado.', 404);
    if (!PACKING_STATUSES.has(order.data()!.status)) {
      throw new PieceError('Só dá para bipar peças de pedido pago que ainda não saiu da loja.');
    }
    const [{ ref, peca }] = await readPieces(tx, [code]);
    if (peca.status === 'pedido' && peca.pedido?.orderId === orderId) {
      throw new PieceError('Essa peça já está neste pacote.');
    }
    if (peca.status !== 'estoque') {
      throw new PieceError(`Essa peça ${peca.status === 'pedido' ? 'já está em outro pedido' : 'já saiu do estoque'}.`);
    }
    const line = orderStockLines(order.data()!.items).find(l => l.sku === peca.sku);
    if (!line) throw new PieceError(`Peça errada: este pedido não tem ${peca.produto} (${peca.variacao}).`);
    const alreadyLinked = (
      await tx.get(
        piecesCollection()
          .where('pedido.orderId', '==', orderId)
          .where('sku', '==', peca.sku)
          .where('status', '==', 'pedido')
          .select(),
      )
    ).size;
    if (alreadyLinked >= line.quantity) {
      throw new PieceError(
        `Este pedido só tem ${plural(line.quantity, 'peça', 'peças')} de ${peca.produto} (${peca.variacao}), e já foram bipadas.`,
      );
    }
    const updated: Piece = { ...peca, status: 'pedido', pedido: { orderId, em: at, por: by } };
    tx.update(ref, { status: 'pedido', pedido: updated.pedido });
    return updated;
  });
}

/** Tira do pacote uma peça bipada por engano (pedido ainda na loja). */
export async function unlinkPieceFromOrder(orderId: string, code: string): Promise<void> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  await adminDb.runTransaction(async tx => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new PieceError('Pedido não encontrado.', 404);
    if (!PACKING_STATUSES.has(order.data()!.status)) {
      throw new PieceError('O pedido já saiu da loja: as peças ficam com ele.');
    }
    const [{ ref, peca }] = await readPieces(tx, [code]);
    if (peca.status !== 'pedido' || peca.pedido?.orderId !== orderId) {
      throw new PieceError('Essa peça não está neste pacote.');
    }
    tx.update(ref, { status: 'estoque', pedido: FieldValue.delete() });
  });
}

/**
 * Pedido cancelado com as peças de volta na loja (ou apagado antes de
 * entregar): as peças bipadas no pacote voltam a ser do estoque. O número
 * do estoque já voltou no fluxo do pedido; aqui só muda o status da peça.
 * Melhor esforço: uma falha não pode desfazer o cancelamento.
 */
export async function releaseOrderPieces(orderId: string): Promise<void> {
  try {
    const snap = await piecesCollection().where('pedido.orderId', '==', orderId).where('status', '==', 'pedido').get();
    if (snap.empty) return;
    const batch = adminDb.batch();
    for (const d of snap.docs) batch.update(d.ref, { status: 'estoque', pedido: FieldValue.delete() });
    await batch.commit();
  } catch (err) {
    console.error('[pecas] não liberou as peças do pedido %s:', orderId, err);
  }
}

/* ── Inventário por varredura ─────────────────────────────────────────── */

interface InventoryCheckSummary {
  /** No sistema como "no estoque", mas não foram bipadas. */
  faltando: Piece[];
  /** Bipadas, mas o sistema diz que saíram (ou estão num pedido). */
  foraDoLugar: Piece[];
  /** Etiquetas lidas que não existem no sistema. */
  desconhecidos: string[];
  /** Por variação conferida: peças no estoque sem etiqueta (o número diz mais do que as etiquetas). */
  semEtiqueta: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>;
  lidas: number;
}

/**
 * Compara as etiquetas bipadas na prateleira com o que o sistema diz. Não
 * muda nada: a pessoa vê a lista e decide (marcar como perdidas, devolver
 * ao estoque as que apareceram). `skus` limita a conferência a essas
 * variações; sem ele, confere a loja toda.
 */
export async function checkInventory(codes: string[], skus: string[] | null): Promise<InventoryCheckSummary> {
  const scannedCodes = new Set(codes);
  const inStock = (await piecesCollection().where('status', '==', 'estoque').get()).docs.map(d => d.data() as Piece);
  const scope = skus ? new Set(skus) : null;
  const inScope = (sku: string) => !scope || scope.has(sku);

  const missing = inStock.filter(p => inScope(p.sku) && !scannedCodes.has(p.codigo));
  const known = new Set(inStock.map(p => p.codigo));
  const otherCodes = [...scannedCodes].filter(c => !known.has(c));
  const otherSnaps = otherCodes.length ? await adminDb.getAll(...otherCodes.map(c => piecesCollection().doc(c))) : [];
  const misplaced: Piece[] = [];
  const unknown: string[] = [];
  otherSnaps.forEach((s, i) => {
    if (s.exists) misplaced.push(s.data() as Piece);
    else unknown.push(otherCodes[i]);
  });

  // Sem etiqueta = o que a loja tem dessa variação (o número do estoque mais
  // as peças de pedidos pagos ainda na prateleira) menos as etiquetadas.
  const labeled = new Map<string, number>();
  for (const p of inStock) labeled.set(p.sku, (labeled.get(p.sku) ?? 0) + 1);
  const invs = scope
    ? (await adminDb.getAll(...[...scope].map(inventory), { fieldMask: INVENTORY_FIELDS })).filter(d => d.exists)
    : (
        await adminDb
          .collection('inventory')
          .select(...INVENTORY_FIELDS)
          .get()
      ).docs;
  const paid = await paidOnShelf(invs.map(d => d.id));
  const infos = new Map<string, ProductInfo>();
  const unlabeled: InventoryCheckSummary['semEtiqueta'] = [];
  for (const inv of invs) {
    const data = inv.data()!;
    const n = Math.max(0, Number(data.quantity) || 0) + (paid.get(inv.id) ?? 0) - (labeled.get(inv.id) ?? 0);
    if (n <= 0) continue;
    const productId = String(data.productId ?? '');
    if (!infos.has(productId)) infos.set(productId, await loadProductInfo(productId));
    const info = infos.get(productId)!;
    unlabeled.push({
      sku: inv.id,
      produto: info.nome,
      variacao: pieceVariantLabel(data.variant, info),
      quantidade: n,
    });
  }
  unlabeled.sort((a, b) => a.produto.localeCompare(b.produto) || a.variacao.localeCompare(b.variacao));
  return {
    faltando: missing,
    foraDoLugar: misplaced,
    desconhecidos: unknown,
    semEtiqueta: unlabeled,
    lidas: scannedCodes.size,
  };
}
