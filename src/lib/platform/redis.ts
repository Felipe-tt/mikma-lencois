/**
 * Cliente único do Upstash Redis (plano free), usado pelo rate limit
 * (src/lib/platform/rateLimit.ts) e pelo cache das cotações das transportadoras
 * (src/lib/shipping/shippingQuoteCache.ts). Sem credencial, `redis` é null e cada
 * uso segue sem Redis.
 */
import 'server-only';

import { Redis } from '@upstash/redis';

// UPSTASH_REDIS_CREDS: 1 secret JSON com { url, token } em vez de 2
// separados, reduz busca no Secret Manager por cold start. As vars antigas
// (UPSTASH_REDIS_REST_URL/TOKEN) foram apagadas do Secret Manager, nao
// existe mais fallback pra elas.
function upstashCreds(): { url?: string; token?: string } {
  const raw = process.env.UPSTASH_REDIS_CREDS;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as { url?: string; token?: string };
  } catch {
    console.error('UPSTASH_REDIS_CREDS: JSON invalido');
    return {};
  }
}

const { url: UPSTASH_URL, token: UPSTASH_TOKEN } = upstashCreds();

export const redis = UPSTASH_URL && UPSTASH_TOKEN ? new Redis({ url: UPSTASH_URL, token: UPSTASH_TOKEN }) : null;

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('upstash_timeout')), ms);
    promise.then(
      v => {
        clearTimeout(timer);
        resolve(v);
      },
      e => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
