import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';

import type { Firestore } from 'firebase-admin/firestore';

import { onlyDigits } from '@/lib/shared/masks';

/**
 * Cartões salvos do cliente (one click buy da AbacatePay): a primeira
 * cobrança no cartão do site devolve um `cardToken` permanente, que cobra o
 * mesmo cartão de novo sem digitar nada nem confirmar no banco.
 *
 * - Só com autorização: o checkout pergunta ("Salvar este cartão"), e a
 *   caixa vem desmarcada.
 * - O cardToken nunca vai para o navegador: fica criptografado em
 *   savedCards/{id} (AES-256-GCM com chave própria, derivada por HKDF, e
 *   amarrado ao id, ao dono e ao ambiente: copiado para outro documento
 *   não abre). As regras do Firestore fecham a coleção para o cliente e a
 *   equipe; o navegador só vê bandeira, final e apelido (/api/user/cards).
 * - Compra com um toque só para endereços onde o cartão já pagou. Endereço
 *   novo pede o cartão digitado de novo (com 3DS do banco): quem roubar a
 *   sessão não manda compra no cartão salvo para outro lugar.
 * - Uma cobrança por vez em cada cartão (trava curta): clique duplo ou duas
 *   abas não cobram duas vezes. Sem resposta da AbacatePay, a trava fica
 *   até vencer: a cobrança pode ter passado (docs: não repetir).
 * - Cada cartão é do ambiente em que foi salvo (teste ou produção): um
 *   cardToken do Modo Teste não vale na chave de produção.
 * - A ligação cliente e cartão é nossa (a AbacatePay aceita qualquer
 *   cardToken da loja): toda leitura confere o uid.
 */

const MAX_SAVED_CARDS = 5;
/** Endereços liberados por cartão (os mais recentes ficam). */
const MAX_ADDRESSES = 20;
const COLLECTION = 'savedCards';
const LOCK_MS = 2 * 60_000;

// ── Criptografia própria dos cartões ───────────────────────────────────────
// Chaves derivadas (HKDF-SHA256) da PII_ENCRYPTION_KEY, uma para cada uso:
// vazar uma não abre a outra, e o CPF nunca divide chave com o cartão.
const PREFIX = 'card1:';
const derived = new Map<string, Buffer>();
function subKey(info: string): Buffer {
  const raw = process.env.PII_ENCRYPTION_KEY;
  if (!raw) throw new Error('PII_ENCRYPTION_KEY não configurada');
  const ikm = Buffer.from(raw, 'base64');
  if (ikm.length !== 32) throw new Error('PII_ENCRYPTION_KEY precisa ter 32 bytes (base64)');
  const cacheKey = `${raw}|${info}`;
  let k = derived.get(cacheKey);
  if (!k) {
    k = Buffer.from(hkdfSync('sha256', ikm, 'mikma-saved-cards', info, 32));
    derived.set(cacheKey, k);
  }
  return k;
}

interface TokenContext {
  id: string;
  uid: string;
  env: CardEnv;
}
const aad = (c: TokenContext) => Buffer.from(`savedCards/${c.id}|${c.uid}|${c.env}`);

/** Cifra o cardToken amarrado ao documento (id, dono e ambiente). */
export function sealCardToken(token: string, ctx: TokenContext): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subKey('card-token:v1'), iv);
  cipher.setAAD(aad(ctx));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('base64url')}.${data.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
}

/** '' se não abrir (outra chave, outro documento, adulterado). */
export function openCardToken(value: unknown, ctx: TokenContext): string {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return '';
  const [iv, data, tag] = value.slice(PREFIX.length).split('.');
  if (!iv || !data || !tag) return '';
  try {
    const decipher = createDecipheriv('aes-256-gcm', subKey('card-token:v1'), Buffer.from(iv, 'base64url'));
    decipher.setAAD(aad(ctx));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** Endereço de entrega para a liberação do cartão: CEP (só dígitos), número e complemento. */
export function cardAddressKey(a: { cep: string; number: string; complement?: string }): string {
  const norm = (v: string) => v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  return [onlyDigits(a.cep), norm(a.number), norm(a.complement ?? '')].join('|');
}

/** Marca do endereço de entrega (HMAC): o documento não guarda o endereço. */
export function cardAddressTag(uid: string, addressKey: string): string {
  return createHmac('sha256', subKey('address:v1')).update(`${uid}|${addressKey}`).digest('base64url');
}
const sameTag = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export type CardEnv = 'test' | 'live';
export const cardEnv = (sandbox: boolean): CardEnv => (sandbox ? 'test' : 'live');

/** O que o cliente vê do cartão (nada que cobre). */
interface SavedCardView {
  id: string;
  brand: string;
  lastFour: string;
  label: string;
  isDefault: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

interface SavedCardDoc {
  uid: string;
  env: CardEnv;
  tokenEnc: string;
  brand: string;
  lastFour: string;
  label: string;
  isDefault: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  /** Endereços (cardAddressTag) onde este cartão já pagou. */
  addressTags?: string[];
  /** Cobrança em andamento até esta hora (ISO). */
  chargingUntil?: string | null;
}

const BRANDS = ['VISA', 'MASTERCARD', 'ELO', 'AMEX', 'HIPERCARD', 'DINERS', 'DISCOVER', 'JCB'] as const;

/** Bandeira como a AbacatePay manda ("VISA", "mastercard"...), ou OTHER. */
export function normalizeBrand(raw: unknown): string {
  const b = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (b === 'AMERICANEXPRESS') return 'AMEX';
  if (b === 'HIPER') return 'HIPERCARD';
  return (BRANDS as readonly string[]).includes(b) ? b : 'OTHER';
}

const BRAND_LABELS: Record<string, string> = {
  VISA: 'Visa',
  MASTERCARD: 'Mastercard',
  ELO: 'Elo',
  AMEX: 'American Express',
  HIPERCARD: 'Hipercard',
  DINERS: 'Diners',
  DISCOVER: 'Discover',
  JCB: 'JCB',
};
/** Nome da bandeira para textos do servidor (e-mail). */
export const brandLabel = (brand: string): string => BRAND_LABELS[brand] ?? 'Cartão';

/** Últimos 4 dígitos, ou '' se não vierem certos. */
export function normalizeLastFour(raw: unknown): string {
  const d = onlyDigits(String(raw ?? '')).slice(-4);
  return d.length === 4 ? d : '';
}

/** Apelido digitado pelo cliente: uma linha, sem caracteres de controle. */
export function cleanLabel(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

/** Id do cartão salvo (o que o navegador manda de volta para cobrar). */
export const isCardId = (v: unknown): v is string => typeof v === 'string' && /^sc_[A-Za-z0-9_-]{16,40}$/.test(v);

const newId = () => `sc_${randomBytes(15).toString('base64url')}`;

function toView(id: string, d: SavedCardDoc): SavedCardView {
  return {
    id,
    brand: d.brand,
    lastFour: d.lastFour,
    label: d.label ?? '',
    isDefault: !!d.isDefault,
    createdAt: d.createdAt,
    lastUsedAt: d.lastUsedAt ?? null,
  };
}

/** Padrão primeiro, depois o usado mais recentemente. */
function byPreference(a: SavedCardView, b: SavedCardView): number {
  if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
  return (b.lastUsedAt ?? b.createdAt).localeCompare(a.lastUsedAt ?? a.createdAt);
}

async function docsOf(db: Firestore, uid: string, env: CardEnv) {
  const snap = await db.collection(COLLECTION).where('uid', '==', uid).get();
  return snap.docs.filter(d => (d.data() as SavedCardDoc).env === env);
}

export async function listSavedCards(db: Firestore, uid: string, env: CardEnv): Promise<SavedCardView[]> {
  return (await docsOf(db, uid, env)).map(d => toView(d.id, d.data() as SavedCardDoc)).sort(byPreference);
}

/**
 * Guarda o cartão da cobrança aprovada e libera o endereço dela. O mesmo
 * cartão (bandeira e final) digitado de novo troca o cardToken pelo mais
 * recente (a AbacatePay manda usar sempre o último) e libera o endereço,
 * mesmo sem a caixa marcada (`onlyExisting`): passou pelo 3DS do banco.
 * Passou do limite: sai o usado há mais tempo. `created` diz se é novo.
 */
export async function saveCardFromCharge(
  db: Firestore,
  uid: string,
  env: CardEnv,
  charge: { cardToken?: unknown; brand?: unknown; lastFour?: unknown },
  opts: { addressKey: string; onlyExisting?: boolean },
  now = new Date().toISOString(),
): Promise<(SavedCardView & { created: boolean }) | null> {
  const token = typeof charge.cardToken === 'string' ? charge.cardToken.trim() : '';
  const lastFour = normalizeLastFour(charge.lastFour);
  if (!token || token.length > 200 || !lastFour) return null;
  const brand = normalizeBrand(charge.brand);

  const existing = await docsOf(db, uid, env);
  const same = existing.find(d => {
    const c = d.data() as SavedCardDoc;
    return c.brand === brand && c.lastFour === lastFour;
  });
  const tag = cardAddressTag(uid, opts.addressKey);
  if (same) {
    const tags = [...((same.data() as SavedCardDoc).addressTags ?? []).filter(t => t !== tag), tag].slice(
      -MAX_ADDRESSES,
    );
    await same.ref.update({
      tokenEnc: sealCardToken(token, { id: same.id, uid, env }),
      lastUsedAt: now,
      addressTags: tags,
    });
    return { ...toView(same.id, { ...(same.data() as SavedCardDoc), lastUsedAt: now }), created: false };
  }
  if (opts.onlyExisting) return null;

  const batch = db.batch();
  const views = existing.map(d => toView(d.id, d.data() as SavedCardDoc));
  if (views.length >= MAX_SAVED_CARDS) {
    // Sai o que não é padrão e foi usado há mais tempo.
    const oldest =
      views
        .filter(v => !v.isDefault)
        .sort(byPreference)
        .at(-1) ?? views.sort(byPreference).at(-1)!;
    batch.delete(db.collection(COLLECTION).doc(oldest.id));
  }
  const id = newId();
  const card: SavedCardDoc = {
    uid,
    env,
    tokenEnc: sealCardToken(token, { id, uid, env }),
    brand,
    lastFour,
    label: '',
    isDefault: !views.some(v => v.isDefault),
    createdAt: now,
    lastUsedAt: now,
    addressTags: [tag],
    chargingUntil: null,
  };
  batch.set(db.collection(COLLECTION).doc(id), card);
  await batch.commit();
  return { ...toView(id, card), created: true };
}

/**
 * cardToken para cobrar, só se o cartão é desta pessoa e deste ambiente.
 * `addressKnown`: o cartão já pagou entrega neste endereço.
 */
export async function savedCardToken(
  db: Firestore,
  uid: string,
  env: CardEnv,
  id: string,
  addressKey: string,
): Promise<{ token: string; card: SavedCardView; addressKnown: boolean } | null> {
  if (!isCardId(id)) return null;
  const snap = await db.collection(COLLECTION).doc(id).get();
  const d = snap.data() as SavedCardDoc | undefined;
  if (!d || d.uid !== uid || d.env !== env) return null;
  const token = openCardToken(d.tokenEnc, { id: snap.id, uid, env });
  if (!token) return null;
  const tag = cardAddressTag(uid, addressKey);
  return { token, card: toView(snap.id, d), addressKnown: (d.addressTags ?? []).some(t => sameTag(t, tag)) };
}

/**
 * Trava o cartão para uma cobrança. false: já tem uma em andamento (clique
 * duplo, outra aba) e esta não pode seguir.
 */
export async function lockSavedCard(db: Firestore, id: string, nowMs = Date.now()): Promise<boolean> {
  const ref = db.collection(COLLECTION).doc(id);
  return db.runTransaction(async tx => {
    const d = (await tx.get(ref)).data() as SavedCardDoc | undefined;
    if (!d) return false;
    if (d.chargingUntil && Date.parse(d.chargingUntil) > nowMs) return false;
    tx.update(ref, { chargingUntil: new Date(nowMs + LOCK_MS).toISOString() });
    return true;
  });
}

/** Solta a trava (a cobrança terminou, aprovada ou recusada). */
export async function unlockSavedCard(db: Firestore, id: string): Promise<void> {
  await db
    .collection(COLLECTION)
    .doc(id)
    .update({ chargingUntil: null })
    .catch(() => {});
}

/** Pagou: marca o uso e solta a trava. */
export async function touchSavedCard(db: Firestore, id: string, now = new Date().toISOString()): Promise<void> {
  await db.collection(COLLECTION).doc(id).update({ lastUsedAt: now, chargingUntil: null });
}

/** Muda apelido e/ou padrão. false se o cartão não é desta pessoa. */
export async function updateSavedCard(
  db: Firestore,
  uid: string,
  id: string,
  patch: { label?: string; isDefault?: boolean },
): Promise<boolean> {
  if (!isCardId(id)) return false;
  return db.runTransaction(async tx => {
    const ref = db.collection(COLLECTION).doc(id);
    const snap = await tx.get(ref);
    const d = snap.data() as SavedCardDoc | undefined;
    if (!d || d.uid !== uid) return false;
    const others = patch.isDefault
      ? (await tx.get(db.collection(COLLECTION).where('uid', '==', uid))).docs.filter(
          o => o.id !== id && (o.data() as SavedCardDoc).env === d.env,
        )
      : [];
    const update: Partial<SavedCardDoc> = {};
    if (patch.label !== undefined) update.label = cleanLabel(patch.label);
    if (patch.isDefault) {
      update.isDefault = true;
      for (const o of others) if ((o.data() as SavedCardDoc).isDefault) tx.update(o.ref, { isDefault: false });
    }
    if (Object.keys(update).length) tx.update(ref, update);
    return true;
  });
}

/**
 * Apaga o cartão. Era o padrão: o usado mais recentemente vira o padrão.
 * false se o cartão não é desta pessoa.
 */
export async function deleteSavedCard(db: Firestore, uid: string, id: string): Promise<boolean> {
  if (!isCardId(id)) return false;
  return db.runTransaction(async tx => {
    const ref = db.collection(COLLECTION).doc(id);
    const snap = await tx.get(ref);
    const d = snap.data() as SavedCardDoc | undefined;
    if (!d || d.uid !== uid) return false;
    const rest = d.isDefault
      ? (await tx.get(db.collection(COLLECTION).where('uid', '==', uid))).docs
          .filter(o => o.id !== id && (o.data() as SavedCardDoc).env === d.env)
          .map(o => toView(o.id, o.data() as SavedCardDoc))
          .sort(byPreference)
      : [];
    tx.delete(ref);
    if (rest[0]) tx.update(db.collection(COLLECTION).doc(rest[0].id), { isDefault: true });
    return true;
  });
}

/** Conta apagada: some todo cartão dela, nos dois ambientes. */
export async function deleteAllSavedCards(db: Firestore, uid: string): Promise<number> {
  const snap = await db.collection(COLLECTION).where('uid', '==', uid).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  snap.docs.forEach(d => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}

/** Para a exportação de dados (LGPD): só o que identifica o cartão para a pessoa. */
export async function exportSavedCards(db: Firestore, uid: string) {
  const snap = await db.collection(COLLECTION).where('uid', '==', uid).get();
  return snap.docs.map(d => {
    const c = d.data() as SavedCardDoc;
    return {
      brand: c.brand,
      lastFour: c.lastFour,
      label: c.label,
      isDefault: c.isDefault,
      environment: c.env,
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt,
    };
  });
}
