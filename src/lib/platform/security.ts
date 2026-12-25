import 'server-only';

import type { DecodedIdToken } from 'firebase-admin/auth';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z, type ZodType, type ZodError } from 'zod';

import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { BodyTooLargeError, readBodyText } from '@/lib/platform/body';
import { clientIpFromHeaders, isPlausibleIp } from '@/lib/platform/ip';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { plural } from '@/lib/shared/plural';
import { hasSecondFactor, usedFirebaseSecondFactor } from '@/lib/staff/staffMfa';

export { isPlausibleIp };

/** Extrai o IP real do cliente.
 *
 * Esse app fica atrás do Firebase Hosting, que por sua vez é servido pela
 * Fastly (dá pra confirmar pelos headers de resposta, tipo
 * "x-served-by: cache-cwb-..."). Isso muda a regra normal de "confia no
 * último IP do X-Forwarded-For": com Firebase Hosting na frente do Cloud
 * Run, o ÚLTIMO valor do X-Forwarded-For é a própria infraestrutura da
 * Fastly, não o visitante, o IP real do cliente vem separado, no header
 * dedicado "fastly-client-ip", que o Firebase Hosting/Fastly define de
 * forma confiável (não é algo que o navegador do visitante controla).
 *
 * Por isso: 1) usa fastly-client-ip quando presente (caminho normal em
 * produção); 2) cai pro ÚLTIMO valor do X-Forwarded-For só como fallback
 * (cenário sem Firebase Hosting na frente, ex: emulador local acessando
 * o Cloud Run direto), nunca o primeiro valor, que é forjável pelo
 * próprio cliente.
 */
export function getClientIp(req: NextRequest): string {
  // Só fontes que o visitante não forja (ver lib/platform/ip.ts). Mesmo assim, rotas
  // sensíveis não dependem só do IP: há limite por e-mail/uid e tetos globais.
  return clientIpFromHeaders(req.headers);
}

interface SafeJsonOk<T = unknown> {
  ok: true;
  data: T;
}
interface SafeJsonErr {
  ok: false;
  response: NextResponse;
}
type SafeJsonResult<T = unknown> = SafeJsonOk<T> | SafeJsonErr;

/**
 * Lê e parseia o body JSON com limite de tamanho.
 * Retorna { ok: true, data } ou { ok: false, response } com 400/413.
 */
export async function safeJson<T = unknown>(req: NextRequest, maxBytes = 8192): Promise<SafeJsonResult<T>> {
  let text: string;
  try {
    text = await readBodyText(req, maxBytes);
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return { ok: false, response: NextResponse.json({ error: 'Payload muito grande' }, { status: 413 }) };
    }
    return { ok: false, response: NextResponse.json({ error: 'JSON inválido' }, { status: 400 }) };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: 'JSON inválido' }, { status: 400 }),
    };
  }
}

/** Endereço de entrega, mesmo shape usado no checkout e no pedido salvo no Firestore. */
export const addressSchema = z.object({
  cep: z
    .string()
    .trim()
    .regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  street: z.string().trim().min(1).max(150),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(100).optional(),
  neighborhood: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().length(2),
});

interface ValidateBodyOk<T> {
  ok: true;
  data: T;
}
interface ValidateBodyErr {
  ok: false;
  response: NextResponse;
}

function formatZodError(err: ZodError): string {
  const first = err.issues[0];
  if (!first) return 'Dados inválidos';
  const path = first.path.join('.');
  return path ? `${path}: ${first.message}` : first.message;
}

/**
 * Lê o body JSON (com limite de tamanho) e valida contra um schema zod.
 * Retorna { ok: true, data } tipado pelo schema, ou { ok: false, response }
 * já pronto pra dar `return` direto na rota, 400 (JSON/schema inválido) ou 413 (payload grande).
 */
export async function validateBody<S extends ZodType>(
  req: NextRequest,
  schema: S,
  maxBytes = 8192,
): Promise<ValidateBodyOk<z.output<S>> | ValidateBodyErr> {
  const raw = await safeJson<unknown>(req, maxBytes);
  if (!raw.ok) return raw;

  const parsed = schema.safeParse(raw.data);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 }),
    };
  }
  return { ok: true, data: parsed.data as z.output<S> };
}

/**
 * Verifica Authorization Bearer e retorna o token ou NextResponse 401.
 */
export function extractBearer(req: NextRequest): { token: string } | { response: NextResponse } {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) {
    return { response: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }) };
  }
  return { token: auth.slice(7) };
}

/** Resposta 429 com Retry-After (nunca 0: "tente já" anularia o limite). */
export function tooManyRequests(
  retryAfterMs: number,
  error = 'Muitas tentativas. Tente novamente em alguns minutos.',
): NextResponse {
  return NextResponse.json(
    { error },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) } },
  );
}

/**
 * 429 que diz quantos minutos faltam para liberar a chave
 * ("Muitas tentativas. Aguarde 12 minutos."). Para limites de vários minutos
 * nas telas de entrada, cadastro e senha.
 */
export function tooManyWaitMinutes(
  key: string,
  message = (wait: string) => `Muitas tentativas. Aguarde ${wait}.`,
): NextResponse {
  const ms = rateLimitRetryAfter(key);
  return tooManyRequests(ms, message(plural(Math.ceil(ms / 60_000), 'minuto', 'minutos')));
}

/**
 * Limite por minuto das ações da equipe: n por conta e 2n pelo IP (várias
 * pessoas da loja na mesma rede). Estourou: devolve o 429, senão null.
 */
export async function limitPerMinute(
  req: NextRequest,
  name: string,
  uid: string,
  n: number,
  error = 'Muitas tentativas. Aguarde um pouco.',
): Promise<NextResponse | null> {
  const key = `${name}:${uid}`;
  if ((await rateLimit(key, n, 60_000)) && (await rateLimit(`${name}-ip:${getClientIp(req)}`, 2 * n, 60_000))) {
    return null;
  }
  return tooManyRequests(rateLimitRetryAfter(key), error);
}

type AuthResult = { ok: true; decoded: DecodedIdToken } | { ok: false; response: NextResponse };

/** Verifica Bearer token e opcionalmente checa roles. checkRevoked=true por padrão. */
const STAFF_ROLES = new Set(['seller', 'admin']);

export async function verifyAuth(
  req: NextRequest,
  options: { roles?: string[]; checkRevoked?: boolean; allowWithoutSecondFactor?: boolean } = {},
): Promise<AuthResult> {
  const { roles, checkRevoked = true, allowWithoutSecondFactor = false } = options;
  const header = req.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) {
    return { ok: false, response: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }) };
  }
  const token = header.slice(7);
  if (token.length > 4096) {
    return { ok: false, response: NextResponse.json({ error: 'Token inválido' }, { status: 401 }) };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token, checkRevoked);
    if (roles?.length) {
      const role = (decoded as DecodedIdToken & { role?: string }).role ?? '';
      if (!roles.includes(role)) {
        return { ok: false, response: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) };
      }
      // Equipe só com verificação em duas etapas nesta sessão (app
      // autenticador ou passkey, ver lib/staff/staffMfa.ts e PainelGuard).
      if (
        STAFF_ROLES.has(role) &&
        !allowWithoutSecondFactor &&
        !hasSecondFactor(decoded) &&
        !(usedFirebaseSecondFactor(decoded) && (await reviewTotp(req, decoded)))
      ) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: 'Verificação em duas etapas obrigatória para a equipe.', code: 'mfa_required' },
            { status: 403 },
          ),
        };
      }
    }
    return { ok: true, decoded };
  } catch {
    return { ok: false, response: NextResponse.json({ error: 'Token inválido' }, { status: 401 }) };
  }
}

/**
 * App autenticador fora do claim mfaOk (token velho, TOTP anterior à trava
 * ou cadastrado por fora do painel): confere no servidor, com cache. Import
 * sob demanda: só este caso carrega o e-mail e as passkeys.
 */
async function reviewTotp(req: NextRequest, decoded: DecodedIdToken): Promise<boolean> {
  const [{ reviewSecondFactor }, { requestPlace }] = await Promise.all([
    import('@/lib/staff/staffTotp'),
    import('@/lib/platform/requestPlace'),
  ]);
  return reviewSecondFactor(decoded, {
    ip: getClientIp(req),
    userAgent: req.headers.get('user-agent'),
    place: requestPlace(req.headers),
  });
}

/**
 * Equipe (vendedor ou admin) com a segunda etapa nesta sessão: devolve o
 * token conferido ou a resposta de erro pronta.
 */
export async function requireStaff(req: NextRequest): Promise<DecodedIdToken | NextResponse> {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  return auth.ok ? auth.decoded : auth.response;
}

/** Só administrador, com a segunda etapa nesta sessão. */
export async function requireAdmin(req: NextRequest): Promise<DecodedIdToken | NextResponse> {
  const auth = await verifyAuth(req, { roles: ['admin'] });
  return auth.ok ? auth.decoded : auth.response;
}

/**
 * Cliente logado pelo site (login confiável, ver lib/auth/loginTicket.ts):
 * devolve o token conferido ou a resposta de erro pronta. Quem usou a senha
 * direto no Firebase, sem a checagem do site, não mexe em pedidos nem dados.
 */
export async function requireTrustedUser(req: NextRequest): Promise<DecodedIdToken | NextResponse> {
  const auth = await verifyAuth(req);
  if (!auth.ok) return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
  return (await requireTrustedLogin(adminDb, auth.decoded)) ?? auth.decoded;
}

/**
 * Valida que uma URL de imagem realmente aponta pro bucket/pasta esperados
 * do Firebase Storage, em vez de aceitar qualquer URL válida.
 *
 * Por quê: várias rotas de produto/rascunho apagam do Storage o arquivo
 * cujo caminho é extraído de uma URL salva anteriormente pelo próprio
 * cliente (campo "images"). Se qualquer URL fosse aceita, um seller/admin
 * mal-intencionado (ou com a conta comprometida) poderia salvar a URL de
 * QUALQUER outro objeto do bucket e fazer o servidor apagá-lo de verdade
 * na hora de excluir o produto/rascunho, o delete usa o Admin SDK, que
 * ignora storage.rules.
 */
/**
 * Caminho no Storage de uma foto de produto da loja (bucket do projeto,
 * pasta products/), ou null para qualquer outra URL. Quem apaga arquivo a
 * partir de uma URL salva só apaga o que esta função devolver.
 */
export function productImagePath(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'firebasestorage.googleapis.com') return null;
    const m = u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!m) return null;
    const [, bucket, encodedPath] = m;
    const expected = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '';
    if (!expected || bucket !== expected) return null;
    const path = decodeURIComponent(encodedPath);
    if (!path.startsWith('products/') || path.split('/').includes('..')) return null;
    return path;
  } catch {
    return null;
  }
}

function isValidProductImageUrl(url: string): boolean {
  return productImagePath(url) !== null;
}

export const productImageUrlSchema = z.string().url().max(500).refine(isValidProductImageUrl, 'URL de imagem inválida');

// Limite generoso pra loja de lençóis/fronhas — ninguém legitimamente
// compra 50+ unidades da mesma peça pelo site. Existe só como teto de
// sanidade, a proteção real é rejeitar não-inteiro/zero/negativo/NaN.
export const MAX_CART_ITEM_QUANTITY = 50;

/**
 * O carrinho (`carts/{uid}`) é escrito direto pelo client SDK do Firestore,
 * sem passar por nenhuma API — `quantity` é dado NÃO CONFIÁVEL, do mesmo
 * jeito que preço, produto e swapSku/swapQtyPerUnit já não são (ver
 * create-pix/create-checkout e src/lib/catalog/pillowcaseSwap.ts).
 *
 * Sem essa validação, um item de carrinho com quantity negativa passava
 * ileso pela checagem de estoque ("disponível < quantidade" é sempre
 * falso pra quantidade negativa) e ainda por cima DIMINUÍA o preço total
 * do pedido (quantidade negativa × preço = valor negativo somado ao
 * total) — um vetor real de fraude de pagamento, não só de estoque.
 */
export function isValidCartQuantity(quantity: unknown): quantity is number {
  return (
    typeof quantity === 'number' && Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_CART_ITEM_QUANTITY
  );
}

/** Teto de linhas no carrinho: cada linha custa leituras no checkout. */
export const MAX_CART_LINES = 40;

// Id que o Firestore aceita como documento (sem barra, sem "."/"..", sem
// __reservado__). O SKU pode ter acento (tamanho_tecido), então não é só ASCII.
function isDocId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= 200 &&
    !v.includes('/') &&
    v !== '.' &&
    v !== '..' &&
    !/^__.*__$/.test(v)
  );
}

/**
 * Carrinho vindo do client SDK, validado antes do checkout: ids com cara de
 * documento (um id com "/" derrubava a rota com erro 500), quantidade válida
 * e no máximo MAX_CART_LINES linhas.
 */
export function isValidCart(items: unknown): items is Array<{ sku: string; productId: string; quantity: number }> {
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.length <= MAX_CART_LINES &&
    items.every(
      i =>
        !!i &&
        typeof i === 'object' &&
        isDocId((i as { sku?: unknown }).sku) &&
        isDocId((i as { productId?: unknown }).productId) &&
        isValidCartQuantity((i as { quantity?: unknown }).quantity) &&
        ((i as { swapSku?: unknown }).swapSku == null || isDocId((i as { swapSku?: unknown }).swapSku)),
    )
  );
}
