import type { Firestore } from 'firebase-admin/firestore';

import { unitsOfSku } from '@/lib/cartLine';
import { fronhaDisplayName, getFronhaCount, swapPairsPerUnit } from '@/lib/fronhaSwap';
import type { CartItem, Product } from '@/types';

/**
 * Carrinho compartilhado ("Montar junto"): o dono gera um link secreto e
 * quem tiver o link mexe no carrinho dele em tempo real. O link aponta pra
 * sharedCarts/{token} → { uid, expiresAt }; o carrinho continua em
 * carts/{uid}, então o checkout do dono não muda. Quem tem o link só
 * escreve por /api/cart/shared/[token], que monta o item a partir do
 * produto no banco (preço, nome e foto nunca vêm do navegador).
 */
export const SHARE_DAYS = 7;
export const MAX_SHARED_LINES = 30;
export const MAX_SHARED_QTY = 20;
export const LOG_MAX = 15;
export const CHAT_MAX = 40;
export const CHAT_TEXT_MAX = 200;
/** Sem sinal por esse tempo, a pessoa sai da lista de online. */
export const VIEWER_TTL_MS = 2 * 60_000;
/** Trava do carrinho enquanto o dono está no checkout (renovada enquanto ele fica lá). */
export const CHECKOUT_LOCK_MS = 20 * 60_000;
export const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
/** Sessões que entraram pelo link atual (as que podem ler o carrinho ao vivo). */
export const MEMBERS_MAX = 50;

/**
 * Lista de quem entrou pelo link (uid da sessão, anônima ou não, e quando),
 * com esta sessão. Passou do teto: saem as que entraram há mais tempo.
 */
export function withMember(
  members: Record<string, number> | undefined,
  uid: string,
  now: number,
): Record<string, number> {
  const list = Object.entries(members ?? {}).filter(([k, at]) => k !== uid && typeof at === 'number');
  list.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries([[uid, now], ...list.slice(0, MEMBERS_MAX - 1)]);
}

/** Teto da lista de online: cada id novo é um campo a mais no carrinho do dono. */
export const VIEWERS_MAX = 30;

interface Viewer {
  name?: string;
  at: number;
}

/**
 * Lista de quem está com o link aberto: tira quem não manda sinal há
 * VIEWER_TTL_MS, põe ou renova quem mandou agora e guarda só os VIEWERS_MAX
 * mais recentes. Sem o teto, ids de navegador inventados faziam o
 * documento do carrinho crescer até o limite do Firestore.
 */
export function activeViewers(
  viewers: Record<string, Viewer> | undefined,
  viewer: string | undefined,
  name: string,
  now: number,
): Record<string, Viewer> {
  const list = Object.entries(viewers ?? {})
    .filter(([k, v]) => k !== viewer && typeof v?.at === 'number' && now - v.at < VIEWER_TTL_MS)
    .sort((a, b) => b[1].at - a[1].at);
  // O dono (id "owner", gravado por /api/cart/share) nunca sai pelo teto.
  const owner = list.filter(([k]) => k === 'owner');
  const others = list.filter(([k]) => k !== 'owner').slice(0, VIEWERS_MAX - owner.length - (viewer ? 1 : 0));
  return Object.fromEntries([...(viewer ? [[viewer, { name, at: now }]] : []), ...owner, ...others]);
}

export type SharedOp =
  | { op: 'add'; productId: string; variantId: string; swapSku?: string | null; quantity?: number }
  | { op: 'qty'; line: string; quantity: number }
  | { op: 'swap'; line: string; swapSku: string | null };

export const lineKey = (i: Pick<CartItem, 'sku' | 'note'>) => (i.note ? `${i.sku}::${i.note}` : i.sku);

/**
 * Devolve uma linha tirada por engano ("Desfazer" do link): um "add" só,
 * com a mesma quantidade e fronha. Em três passos (add, qty e swap pela
 * linha sem troca), com o mesmo jogo já no carrinho sem troca, o qty
 * sobrescrevia a quantidade dele e o swap trocava a fronha da linha errada.
 */
export function restoreOp(
  item: Pick<CartItem, 'productId' | 'variant' | 'quantity' | 'swapSku'>,
): Extract<SharedOp, { op: 'add' }> {
  return {
    op: 'add',
    productId: item.productId,
    variantId: item.variant.id,
    quantity: Math.min(MAX_SHARED_QTY, Math.max(1, item.quantity)),
    ...(item.swapSku ? { swapSku: item.swapSku } : {}),
  };
}

async function available(db: Firestore, sku: string): Promise<number> {
  const inv = (await db.collection('inventory').doc(sku).get()).data();
  // Sem documento de estoque = indisponível (mesma regra da loja e do checkout).
  return inv ? Math.max(0, (inv.quantity ?? 0) - (inv.reserved ?? 0)) : 0;
}

async function activeProduct(db: Firestore, id: string): Promise<Product | null> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
  const snap = await db.collection('products').doc(id).get();
  const p = snap.exists ? ({ id: snap.id, ...snap.data() } as Product) : null;
  return p && p.active !== false ? p : null;
}

export interface SwapFields {
  note: string;
  swapSku: string;
  swapQtyPerUnit: number;
  swapImage?: string;
}

/**
 * Campos da troca de fronha de um jogo de cama a partir dos produtos (o
 * jogo e a fronha avulsa): mesma conta no servidor, no carrinho do dono e
 * no checkout (sanitizeSwaps).
 */
export function swapFieldsFrom(
  main: Pick<Product, 'fronhaCount' | 'variants'>,
  fronha: Pick<Product, 'name' | 'images' | 'variants'>,
  swapSku: string,
): SwapFields {
  const size = { fronhaCount: main.fronhaCount, variantSize: main.variants?.[0]?.size };
  return {
    note: `Fronha trocada: ${fronhaDisplayName({ name: fronha.name, colorName: fronha.variants?.[0]?.colorName }, getFronhaCount(size))}`,
    swapSku,
    swapQtyPerUnit: swapPairsPerUnit(size),
    ...(fronha.images?.[0] ? { swapImage: fronha.images[0] } : {}),
  };
}

/**
 * Itens com a fronha da linha trocada (ou de volta a do jogo, com null).
 * Se já existe uma linha igual, junta as quantidades.
 */
export function withSwappedLine(items: CartItem[], current: CartItem, swap: SwapFields | null): CartItem[] {
  const { swapSku: _s, swapQtyPerUnit: _q, note: _n, swapImage: _i, ...base } = current;
  const next: CartItem = swap ? { ...base, ...swap } : base;
  const twin = items.find(i => i !== current && lineKey(i) === lineKey(next));
  return twin
    ? items
        .filter(i => i !== current)
        .map(i => (i === twin ? { ...i, quantity: Math.min(MAX_SHARED_QTY, i.quantity + current.quantity) } : i))
    : items.map(i => (i === current ? next : i));
}

/**
 * Campos da troca de fronha de um jogo de cama: só por uma Fronha ativa
 * (mesma regra de sanitizeSwaps, que o checkout ainda reaplica).
 */
async function swapFields(db: Firestore, main: Product, swapSku: string): Promise<SwapFields | { error: string }> {
  if (main.category !== 'Jogos de cama') return { error: 'Esse item não tem troca de fronha.' };
  const [fid, vid] = swapSku.split('_');
  const fronha = await activeProduct(db, fid ?? '');
  if (fronha?.category !== 'Fronhas' || !fronha.variants?.some(v => v.id === vid)) {
    return { error: 'Fronha indisponível.' };
  }
  return swapFieldsFrom(main, fronha, swapSku);
}

/**
 * Confere o estoque dos SKUs que a alteração faz o carrinho levar a mais,
 * somando todas as linhas (mesma conta do checkout em expandStockLines):
 * linha a linha, o mesmo jogo com e sem fronha trocada, ou a fronha avulsa
 * e a da troca, passavam do estoque e só travavam no pagamento do dono.
 */
async function overStock(
  db: Firestore,
  before: CartItem[],
  after: CartItem[],
  mainSku: string,
): Promise<{ error: string } | null> {
  const skus = new Set(after.flatMap(i => (i.swapSku ? [i.sku, i.swapSku] : [i.sku])));
  for (const sku of skus) {
    const need = unitsOfSku(after, sku);
    if (need <= unitsOfSku(before, sku)) continue;
    if (need > (await available(db, sku))) {
      return { error: sku === mainSku ? 'Sem mais unidades em estoque.' : 'Essa fronha está sem estoque.' };
    }
  }
  return null;
}

/** Aplica uma alteração e devolve os itens novos e o texto do aviso. */
export async function applySharedOp(
  db: Firestore,
  items: CartItem[],
  o: SharedOp,
): Promise<{ items: CartItem[]; text: string } | { error: string }> {
  if (o.op === 'add') {
    const p = await activeProduct(db, o.productId);
    const variant = p?.variants?.find(v => v.id === o.variantId);
    if (!p || !variant) return { error: 'Produto indisponível.' };
    const add = o.quantity ?? 1;
    if (!Number.isInteger(add) || add < 1 || add > MAX_SHARED_QTY) return { error: 'Quantidade inválida.' };
    const sku = `${p.id}_${variant.id}`;
    // Jogo de cama já com a fronha trocada (escolhida antes de adicionar).
    const swap = o.swapSku ? await swapFields(db, p, o.swapSku) : null;
    if (swap && 'error' in swap) return swap;
    const key = swap ? lineKey({ sku, note: swap.note }) : sku;
    const existing = items.find(i => lineKey(i) === key);
    if (!existing && items.length >= MAX_SHARED_LINES) return { error: 'O carrinho já está cheio.' };
    const qty = (existing?.quantity ?? 0) + add;
    if (qty > MAX_SHARED_QTY) return { error: 'Sem mais unidades em estoque.' };
    const item: CartItem = {
      productId: p.id,
      productName: p.name,
      sku,
      variant,
      quantity: qty,
      unitPrice: p.price,
      image: p.images?.[0] ?? '',
      ...(swap ?? {}),
    };
    // Linha que já existia sai com o preço de agora (o subtotal do link usa ele).
    const next = existing
      ? items.map(i => (i === existing ? { ...i, quantity: qty, unitPrice: p.price } : i))
      : [...items, item];
    const over = await overStock(db, items, next, sku);
    if (over) return over;
    return { items: next, text: `adicionou ${p.name}${swap ? ' com outra fronha' : ''}` };
  }

  const current = items.find(i => lineKey(i) === o.line);
  if (!current) return { error: 'Esse item já saiu do carrinho.' };

  if (o.op === 'qty') {
    if (!Number.isInteger(o.quantity) || o.quantity < 0 || o.quantity > MAX_SHARED_QTY) {
      return { error: 'Quantidade inválida.' };
    }
    if (o.quantity === 0) return { items: items.filter(i => i !== current), text: `tirou ${current.productName}` };
    if (o.quantity > current.quantity) {
      // Produto desativado ou variação apagada depois de entrar: só diminui ou tira.
      const p = await activeProduct(db, current.productId);
      if (!p?.variants?.some(v => v.id === current.variant?.id)) return { error: 'Produto indisponível.' };
    }
    const next = items.map(i => (i === current ? { ...i, quantity: o.quantity } : i));
    const over = await overStock(db, items, next, current.sku);
    if (over) return over;
    return { items: next, text: `mudou a quantidade de ${current.productName}` };
  }

  // Troca de fronha: só em Jogo de Cama, por uma Fronha ativa (mesma regra
  // de sanitizeSwaps, que o checkout ainda reaplica).
  const main = await activeProduct(db, current.productId);
  if (!main) return { error: 'Esse item não tem troca de fronha.' };
  let swap: SwapFields | null = null;
  let text = `voltou a fronha padrão de ${current.productName}`;
  if (o.swapSku) {
    const f = await swapFields(db, main, o.swapSku);
    if ('error' in f) return f;
    swap = f;
    text = `trocou a fronha de ${current.productName}`;
  } else if (main.category !== 'Jogos de cama') {
    return { error: 'Esse item não tem troca de fronha.' };
  }
  const next = withSwappedLine(items, current, swap);
  const over = await overStock(db, items, next, current.sku);
  if (over) return over;
  return { items: next, text };
}
