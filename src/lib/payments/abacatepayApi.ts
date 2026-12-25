/**
 * Chamadas à API v2 da AbacatePay usadas fora da criação da cobrança:
 * consultar status (PIX e checkout de cartão) e estornar.
 *
 * Regras da própria AbacatePay (README do @abacatepay/sdk):
 * - GET pode ser repetido em timeout/5xx.
 * - POST que mexe com dinheiro (estorno) NÃO se repete em timeout: pode ter
 *   sido processado. Aqui ele falha e quem chamou consulta antes de tentar de
 *   novo (o estorno é sempre do valor total e a AbacatePay recusa o segundo).
 */
import 'server-only';

export const ABACATEPAY_BASE = 'https://api.abacatepay.com/v2';

/**
 * Cria o PIX com uma nova tentativa em falha de rede, 5xx ou 429: com o
 * mesmo externalId a AbacatePay devolve o PIX pendente já criado (docs v2),
 * então repetir não gera cobrança dupla. A segunda falha de rede vira uma
 * resposta 504, que quem chama já sabe tratar (desfazer o pedido).
 */
export async function createPixWithRetry(call: () => Promise<Response>): Promise<Response> {
  try {
    const res = await call();
    if (res.status < 500 && res.status !== 429) return res;
  } catch {
    /* timeout/rede: tenta de novo abaixo */
  }
  await new Promise(r => setTimeout(r, 800));
  return call().catch(() => new Response(JSON.stringify({ error: 'timeout' }), { status: 504 }));
}

/**
 * `data` de uma resposta 2xx da AbacatePay, ou null se o corpo não for o
 * JSON esperado. Quem chama desfaz o pedido em vez de cair no erro 500 com
 * o estoque ainda reservado.
 */
export function parseAbacateData<T extends object>(text: string): T | null {
  try {
    const data = (JSON.parse(text) as { data?: unknown } | null)?.data;
    return data && typeof data === 'object' ? (data as T) : null;
  } catch {
    return null;
  }
}

export function abacatePayKey(sandbox: boolean): string {
  return (sandbox ? process.env.ABACATEPAY_SANDBOX_API_KEY : process.env.ABACATEPAY_API_KEY) ?? '';
}

type AbacateResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function request<T>(
  path: string,
  sandbox: boolean,
  init: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {},
): Promise<AbacateResult<T>> {
  const key = abacatePayKey(sandbox);
  if (!key) return { ok: false, status: 0, error: 'Chave da AbacatePay não configurada' };
  const method = init.method ?? 'GET';
  const attempts = method === 'GET' ? 2 : 1;
  let last: AbacateResult<T> = { ok: false, status: 0, error: 'sem resposta' };
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${ABACATEPAY_BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        data?: T;
        error?: string | null;
        success?: boolean;
      } | null;
      if (res.ok && json && json.success !== false && json.data != null) return { ok: true, data: json.data };
      last = { ok: false, status: res.status, error: (json?.error as string) || `HTTP ${res.status}` };
      if (res.status < 500 && res.status !== 429) return last;
    } catch (err) {
      last = { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return last;
}

type ChargeStatus =
  | 'PENDING'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'PAID'
  | 'APPROVED'
  | 'UNDER_DISPUTE'
  | 'REFUNDED'
  | 'REDEEMED'
  | 'FAILED'
  | 'ACTIVE';

/** Status do PIX transparente (`pix_char_...`). Sem cache, feito para polling. */
export function checkPixStatus(txId: string, sandbox: boolean) {
  return request<{ id: string; status: ChargeStatus; expiresAt: string }>(
    `/transparents/check?id=${encodeURIComponent(txId)}`,
    sandbox,
  );
}

/** Status do checkout de cartão (`bill_...`). */
export function getCheckoutStatus(checkoutId: string, sandbox: boolean) {
  return request<{ id: string; status: ChargeStatus; externalId: string | null }>(
    `/checkouts/get?id=${encodeURIComponent(checkoutId)}`,
    sandbox,
  );
}

interface AbacateRefund {
  id: string;
  status: string;
  amount: number;
  reason: string | null;
  originalId: string;
}

/**
 * Estorno total. Cobrança transparente (PIX `pix_char_` ou cartão `card_`):
 * /transparents/refund. Cartão pela página da AbacatePay: /checkouts/refund
 * com o `bill_`.
 */
export function refundCharge(kind: 'transparent' | 'checkout', id: string, reason: string, sandbox: boolean) {
  const path = kind === 'transparent' ? '/transparents/refund' : '/checkouts/refund';
  return request<AbacateRefund>(path, sandbox, {
    method: 'POST',
    body: { id, reason: reason.slice(0, 500) },
    timeoutMs: 30_000,
  });
}

// ── PIX para o cliente (devolução parcial, diferença de troca) ─────────────
// O estorno da AbacatePay é sempre do valor total. Para devolver só uma
// parte, a loja manda um PIX para a chave CPF do cliente (/pix/send). A
// taxa sai do próprio valor; quem chama soma a taxa para o cliente receber
// o valor cheio. Uma transferência por loja a cada 30 s; o externalId é a
// chave de idempotência (repetir devolve a mesma transferência).
interface AbacateTransfer {
  id: string;
  status: string;
  amount: number;
  platformFee: number;
  receiptUrl?: string;
  externalId?: string;
}

export function sendPixTransfer(
  body: { amount: number; externalId: string; description?: string; cpf: string },
  sandbox: boolean,
) {
  return request<AbacateTransfer>('/pix/send', sandbox, {
    method: 'POST',
    body: {
      amount: body.amount,
      externalId: body.externalId,
      ...(body.description ? { description: body.description.slice(0, 140) } : {}),
      pix: { key: body.cpf, type: 'CPF' },
    },
    timeoutMs: 30_000,
  });
}

export function getPixTransfer(id: string, sandbox: boolean) {
  return request<AbacateTransfer>(`/pix/get?id=${encodeURIComponent(id)}`, sandbox);
}

// ── Cartão no próprio site (checkout transparente) ──────────────────────────

interface CardCharge {
  id: string; // card_...
  amount: number;
  status: ChargeStatus;
  brand?: string;
  lastFour?: string;
  installmentCount?: number;
  installmentAmount?: number;
  /** Cartão salvo (one click buy): cobra de novo sem o cliente digitar. Nunca vai ao navegador. */
  cardToken?: string;
}

/**
 * Cobra o cartão com o token `ctok_` gerado pelo abacatepay.js no navegador
 * (docs: Criar cobrança Cartão). O `amount` precisa ser o mesmo usado no
 * AbacatePay.create da página. Sem nova tentativa: timeout não é recusa, a
 * cobrança pode ter passado (status 0 = sem resposta; quem chama trata).
 */
export function createCardCharge(input: {
  /** `ctok_` do abacatepay.js (cartão digitado agora)... */
  token?: string;
  /** ...ou o cardToken de um cartão salvo. Nunca os dois. */
  cardToken?: string;
  amount: number;
  installments: number;
  customer: { name: string; email: string; taxId: string; cellphone: string };
  metadata: Record<string, string>;
  sandbox: boolean;
}) {
  return request<CardCharge>('/transparents/create', input.sandbox, {
    method: 'POST',
    timeoutMs: 45_000,
    body: {
      method: 'CARD',
      data: {
        amount: input.amount,
        ...(input.cardToken ? { cardToken: input.cardToken } : { token: input.token }),
        installmentCount: input.installments,
        customer: input.customer,
        metadata: input.metadata,
      },
    },
  });
}

/**
 * Arquiva o produto de uso único que a página de pagamento do cartão criou
 * para o pedido (docs: Excluir produto, fica ARCHIVED; cobranças feitas
 * continuam no histórico). Sem isso, cada pedido não pago deixava um
 * "Pedido #..." para sempre no catálogo da AbacatePay.
 */
function archiveProduct(id: string, sandbox: boolean) {
  return request<{ id: string; status: string }>('/products/delete', sandbox, {
    method: 'POST',
    body: { id },
    timeoutMs: 8_000,
  });
}

/** Pedido não pago cancelado: arquiva o produto dele, se houver (best-effort). */
export async function archiveOrderProduct(payment: unknown): Promise<void> {
  const p = payment as { abacateProductId?: unknown; abacateSandbox?: unknown } | undefined;
  if (typeof p?.abacateProductId !== 'string' || !p.abacateProductId) return;
  await archiveProduct(p.abacateProductId, !!p.abacateSandbox).catch(() => {});
}

/** Uma cobrança transparente pelo id (cartão usa esta; /check é só PIX). */
export function getTransparent(id: string, sandbox: boolean) {
  return request<{ id: string; status: ChargeStatus }>(`/transparents/get?id=${encodeURIComponent(id)}`, sandbox);
}
