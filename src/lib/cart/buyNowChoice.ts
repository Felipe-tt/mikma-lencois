import { readSession, writeSession } from '@/lib/platform/safeStorage';

/**
 * O que foi escolhido no "Comprar agora", nesta aba. O checkout abre como
 * página inteira: quem voltava achava o tamanho, a quantidade e a fronha no
 * padrão, tocava de novo e levava dois jogos, um com cada fronha.
 */
export interface BuyNowChoice {
  variantId: string;
  qty: number;
  swapSku: string | null;
}

const KEY = 'mikma_escolha';
const KEEP_MS = 30 * 60 * 1000;

export function saveBuyNowChoice(productId: string, choice: BuyNowChoice, now = Date.now()) {
  writeSession(KEY, JSON.stringify({ ...choice, productId, at: now }));
}

/** Texto guardado, para o useSyncExternalStore (o mesmo texto, a mesma leitura). */
export const readRawChoice = () => readSession(KEY) ?? '';

export function parseChoice(raw: string, productId: string, at?: number): BuyNowChoice | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw);
    const now = at ?? Date.now();
    if (c.productId !== productId || !(now - c.at < KEEP_MS) || !(c.qty >= 1)) return null;
    return { variantId: String(c.variantId), qty: Math.floor(c.qty), swapSku: c.swapSku ? String(c.swapSku) : null };
  } catch {
    return null;
  }
}
