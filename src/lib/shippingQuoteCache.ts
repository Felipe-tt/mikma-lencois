/**
 * Cache da resposta crua das transportadoras (preço e prazo de Correios
 * contrato, Melhor Envio e Jadlog). A mesma cotação repetida (mesmo CEP,
 * mesmo pacote, mesmo valor declarado) sai daqui em vez de esperar a
 * transportadora de novo.
 *
 * Só guarda o que a transportadora respondeu. Tudo que é regra da loja
 * (frete grátis, cupom, caixa de frete, retirada, Uber, prazo de postagem,
 * horário da loja) continua sendo calculado na hora em
 * computeShippingOptions, em cima de uma cópia do que está aqui.
 *
 * Camadas: memória da instância (60 s, até 500 cotações), depois o Upstash
 * Redis (6 h). Duas cotações iguais ao mesmo tempo chamam a transportadora
 * uma vez só. Redis ausente, lento (400 ms), fora do ar ou sem quota: segue
 * para a transportadora como antes, sem erro para o cliente.
 *
 * A chave é um hash de CEPs, pacote, valor declarado e serviços: nada que
 * identifique o cliente.
 */
import { createHash } from 'node:crypto';

import { redis, withTimeout } from '@/lib/redis';
import type { PackageDimensions, ShippingOption } from '@/lib/shipping-pricing';

const PREFIX = 'frete:v1';
const REDIS_TTL_S = 6 * 60 * 60;
const REDIS_TIMEOUT_MS = 400;
// Depois de uma falha do Redis, fica sem ele por um tempo: senão, com o
// Redis fora, toda cotação esperaria os 400 ms antes de ir à transportadora.
const REDIS_PAUSE_MS = 30_000;
const L1_TTL_MS = 60_000;
const L1_MAX = 500;
const MAX_BYTES = 8 * 1024;

export interface QuoteKey {
  carrier: 'correios' | 'melhorenvio' | 'jadlog';
  sandbox: boolean;
  fromCep: string;
  toCep: string;
  pkg: PackageDimensions;
  /** Só para quem manda o valor ao cotar (seguro). Os Correios não mandam. */
  declaredValueCents?: number;
  services: string;
  /** Conta usada na cotação (preço negociado muda por conta). Entra só no hash. */
  account?: string;
}

interface Options {
  /** A resposta pode ser guardada? (sem erro, completa, sem preço de reserva). */
  cacheable: (options: ShippingOption[]) => boolean;
  /** Cópia para quem esperou a mesma cotação e ela não foi guardada. */
  copy?: (o: ShippingOption) => ShippingOption;
}

const stats = { l1Hit: 0, redisHit: 0, miss: 0, erro: 0 };
const l1 = new Map<string, { json: string; expiresAt: number }>();
const flights = new Map<string, Promise<{ options: ShippingOption[]; json: string | null }>>();
let redisPausedUntil = 0;

/** Contadores desde que a instância subiu (para o /api/cron/health). */
export function shippingQuoteCacheStats() {
  return { ...stats, memoria: l1.size };
}

/** Só para os testes. */
export function resetShippingQuoteCache() {
  l1.clear();
  flights.clear();
  redisPausedUntil = 0;
  stats.l1Hit = stats.redisHit = stats.miss = stats.erro = 0;
}

export function shippingQuoteKey(k: QuoteKey): string {
  const digits = (s: string) => s.replace(/\D/g, '');
  const material = JSON.stringify([
    digits(k.fromCep),
    digits(k.toCep),
    k.pkg.heightCm,
    k.pkg.widthCm,
    k.pkg.lengthCm,
    k.pkg.weightKg,
    k.declaredValueCents ?? null,
    k.services,
    k.account ?? '',
  ]);
  const hash = createHash('sha256').update(material).digest('hex');
  return `${PREFIX}:${k.carrier}:${k.sandbox ? 'sandbox' : 'prod'}:${hash}`;
}

/** Só os campos de preço e prazo, conferidos (o Redis não é fonte confiável). */
function sanitize(value: unknown): ShippingOption[] | null {
  const list = typeof value === 'string' ? safeParse(value) : value;
  if (!Array.isArray(list) || list.length === 0 || list.length > 10) return null;
  const out: ShippingOption[] = [];
  for (const o of list) {
    if (!o || typeof o !== 'object') return null;
    const { carrier, label, priceCents, estimatedDays, tag } = o as Record<string, unknown>;
    if (typeof carrier !== 'string' || typeof label !== 'string') return null;
    if (!Number.isSafeInteger(priceCents) || (priceCents as number) <= 0) return null;
    if (
      typeof estimatedDays !== 'number' ||
      !Number.isFinite(estimatedDays) ||
      estimatedDays < 0 ||
      estimatedDays > 120
    ) {
      return null;
    }
    out.push({
      carrier,
      label,
      priceCents: priceCents as number,
      estimatedDays,
      available: true,
      ...(tag === 'economico' || tag === 'rapido' ? { tag } : {}),
    });
  }
  return out;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function l1Get(key: string): string | null {
  const hit = l1.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    l1.delete(key);
    return null;
  }
  return hit.json;
}

function l1Set(key: string, json: string) {
  l1.delete(key);
  l1.set(key, { json, expiresAt: Date.now() + L1_TTL_MS });
  while (l1.size > L1_MAX) l1.delete(l1.keys().next().value as string);
}

function redisUsable(): boolean {
  return !!redis && Date.now() >= redisPausedUntil;
}

function redisFailed() {
  stats.erro++;
  redisPausedUntil = Date.now() + REDIS_PAUSE_MS;
}

async function redisGet(key: string): Promise<string | null> {
  if (!redis || !redisUsable()) return null;
  try {
    const raw = await withTimeout(redis.get<unknown>(key), REDIS_TIMEOUT_MS);
    if (raw == null) return null;
    const options = sanitize(raw);
    return options ? JSON.stringify(options) : null;
  } catch {
    redisFailed();
    return null;
  }
}

/** Em segundo plano: a resposta ao cliente não espera o Redis. */
function redisSet(key: string, json: string) {
  if (!redis || !redisUsable()) return;
  withTimeout(redis.set(key, json, { ex: REDIS_TTL_S }), REDIS_TIMEOUT_MS * 2).catch(redisFailed);
}

const parse = (json: string) => JSON.parse(json) as ShippingOption[];

/**
 * Cotação da transportadora passando pelo cache. Sempre devolve objetos
 * novos: computeShippingOptions altera as opções (frete grátis, prazo).
 */
export async function cachedCarrierQuote(
  k: QuoteKey,
  fetcher: () => Promise<ShippingOption[]>,
  { cacheable, copy = o => ({ ...o }) }: Options,
): Promise<ShippingOption[]> {
  // CEP incompleto não chega à transportadora com sentido: não guarda.
  if (k.toCep.replace(/\D/g, '').length !== 8) return fetcher();
  const key = shippingQuoteKey(k);

  const mem = l1Get(key);
  if (mem) {
    stats.l1Hit++;
    return parse(mem);
  }

  const running = flights.get(key);
  if (running) {
    const r = await running;
    return r.json ? parse(r.json) : r.options.map(copy);
  }

  const flight = (async () => {
    const fromRedis = await redisGet(key);
    if (fromRedis) {
      stats.redisHit++;
      l1Set(key, fromRedis);
      return { options: parse(fromRedis), json: fromRedis };
    }
    stats.miss++;
    const options = await fetcher();
    let json: string | null = null;
    if (options.length > 0 && options.every(o => o.priceCents > 0) && cacheable(options)) {
      const clean = sanitize(options);
      const s = clean ? JSON.stringify(clean) : '';
      if (clean && Buffer.byteLength(s) <= MAX_BYTES) {
        json = s;
        l1Set(key, json);
        redisSet(key, json);
      }
    }
    return { options, json };
  })();
  flights.set(key, flight);
  try {
    return (await flight).options;
  } finally {
    flights.delete(key);
  }
}
