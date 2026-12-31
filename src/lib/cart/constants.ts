/** Limites do carrinho compartilhado ("Montar junto"), sem dependência de servidor. */
export const SHARE_DAYS = 7;
export const MAX_SHARED_LINES = 30;
export const MAX_SHARED_QTY = 20;
export const LOG_MAX = 15;
export const CHAT_MAX = 40;
export const CHAT_TEXT_MAX = 200;
/** Sem sinal por esse tempo, a pessoa sai da lista de online. */
export const VIEWER_TTL_MS = 2 * 60_000;
/** Trava do carrinho enquanto o dono está no checkout (renovada enquanto ele fica lá). */
/** Marca, nesta aba, de que foi ela que travou o carrinho no checkout. */
export const CHECKOUT_LOCK_KEY = 'mikma-checkout-trava';
export const CHECKOUT_LOCK_MS = 20 * 60_000;
export const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
/** Sessões que entraram pelo link atual (as que podem ler o carrinho ao vivo). */
export const MEMBERS_MAX = 50;
/** Teto da lista de online: cada id novo é um campo a mais no carrinho do dono. */
export const VIEWERS_MAX = 30;
