import { getImageProps } from 'next/image';
import { preload } from 'react-dom';

import type { CartItem } from '@/types';

/**
 * Estoque e fotos do carrinho pedidos junto com o carrinho, não depois dele.
 *
 * Antes o estoque só era pedido quando o carrinho chegava do banco, e a foto
 * do primeiro item (o maior pedaço da tela) só depois do estoque: três idas
 * e voltas em fila. Agora, assim que se sabe quem é a pessoa, o pedido do
 * estoque sai com os SKUs da última visita, guardados neste aparelho, e as
 * fotos começam a baixar. Quando o carrinho chega, se os SKUs forem os
 * mesmos, usa essa resposta; se mudaram, pede de novo como antes. Nada é
 * mostrado a partir da lembrança: ela só adianta pedidos de dados públicos.
 */

const KEY = 'mikma-cart-hint:';
// Resposta adiantada mais velha que isto é pedida de novo.
const MAX_AGE_MS = 5000;
// Fotos que aparecem sem rolar no celular.
const IMAGES = 2;

/** SKUs do carrinho, com a fronha trocada do jogo de cama, sem repetição. */
export function cartSkus(items: CartItem[]): string[] {
  return Array.from(new Set(items.flatMap(i => (i.swapSku ? [i.sku, i.swapSku] : [i.sku]))));
}

function fetchStock(skus: string[]): Promise<Record<string, number>> {
  // Pelo servidor: o documento de estoque não é público (tem o histórico).
  return fetch(`/api/stock?skus=${encodeURIComponent(skus.join(','))}`).then(res => (res.ok ? res.json() : {}));
}

/** Mesmas props do <Image> da linha (CartItemList): o navegador reaproveita o download. */
export function preloadCartImage(src: string, high: boolean) {
  const { props } = getImageProps({ src, alt: '', fill: true, sizes: '96px' });
  preload(props.src, {
    as: 'image',
    imageSrcSet: props.srcSet,
    imageSizes: props.sizes,
    fetchPriority: high ? 'high' : 'low',
  });
}

let early: { uid: string; key: string; at: number; stock: Promise<Record<string, number>> } | null = null;

/** Lê a lembrança da última visita e adianta estoque e fotos. */
export function prefetchCart(uid: string) {
  let hint: { skus?: unknown; images?: unknown } | null = null;
  try {
    hint = JSON.parse(localStorage.getItem(KEY + uid) ?? 'null');
  } catch {
    return;
  }
  const skus = Array.isArray(hint?.skus) ? hint.skus.filter((s): s is string => typeof s === 'string') : [];
  if (!skus.length) return;
  const stock = fetchStock(skus);
  // Rejeição tratada por quem usar; aqui só evita o aviso de promessa solta.
  stock.catch(() => {});
  early = { uid, key: skus.join(','), at: Date.now(), stock };
  const images = Array.isArray(hint?.images) ? hint.images.filter((s): s is string => typeof s === 'string') : [];
  images.slice(0, IMAGES).forEach((src, i) => {
    try {
      preloadCartImage(src, i === 0);
    } catch {
      /* endereço de foto que o next/image não aceita: a linha baixa sozinha */
    }
  });
}

/** Estoque destes SKUs: a resposta adiantada, se for deles e recente, ou um pedido novo. */
export function stockFor(uid: string, skus: string[]): Promise<Record<string, number>> {
  const hit = early;
  early = null;
  if (hit && hit.uid === uid && hit.key === skus.join(',') && Date.now() - hit.at <= MAX_AGE_MS) return hit.stock;
  return fetchStock(skus);
}

/** Guarda os SKUs e as fotos de agora para a próxima visita (vazio apaga). */
export function rememberCart(uid: string, items: CartItem[]) {
  try {
    if (!items.length) {
      localStorage.removeItem(KEY + uid);
      return;
    }
    const images = items.slice(0, IMAGES).flatMap(i => (i.image ? [i.image] : []));
    localStorage.setItem(KEY + uid, JSON.stringify({ skus: cartSkus(items), images }));
  } catch {
    /* sem storage: só não adianta na próxima */
  }
}
