import { randomBytes } from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { decryptPii, encryptPii } from '@/lib/piiCrypto';

/**
 * Cartões salvos do cliente (one click buy da AbacatePay): a primeira
 * cobrança no cartão do site devolve um `cardToken` permanente, que cobra o
 * mesmo cartão de novo sem digitar nada nem confirmar no banco.
 *
 * - Só com autorização: o checkout pergunta ("Salvar este cartão"), e a
 *   caixa vem desmarcada.
 * - O cardToken nunca vai para o navegador: fica criptografado
 *   (AES-256-GCM, mesma chave do CPF) em savedCards/{id}, coleção que as
 *   regras do Firestore fecham para o cliente. O navegador só vê bandeira,
 *   final e apelido, pelas rotas /api/user/cards.
 * - Cada cartão é do ambiente em que foi salvo (teste ou produção): um
 *   cardToken do Modo Teste não vale na chave de produção.
 * - A ligação cliente e cartão é nossa (a AbacatePay aceita qualquer
 *   cardToken da loja): toda leitura confere o uid.
 */

export const MAX_SAVED_CARDS = 5;
const COLLECTION = 'savedCards';

export type CardEnv = 'test' | 'live';
export const cardEnv = (sandbox: boolean): CardEnv => (sandbox ? 'test' : 'live');

/** O que o cliente vê do cartão (nada que cobre). */
export type SavedCardView = {
  id: string;
  brand: string;
  lastFour: string;
  label: string;
  isDefault: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

type SavedCardDoc = {
  uid: string;
  env: CardEnv;
  tokenEnc: string;
  brand: string;
  lastFour: string;
  label: string;
  isDefault: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

const BRANDS = ['VISA', 'MASTERCARD', 'ELO', 'AMEX', 'HIPERCARD', 'DINERS', 'DISCOVER', 'JCB'] as const;

/** Bandeira como a AbacatePay manda ("VISA", "mastercard"...), ou OTHER. */
export function normalizeBrand(raw: unknown): string {
  const b = String(raw ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (b === 'AMERICANEXPRESS') return 'AMEX';
  if (b === 'HIPER') return 'HIPERCARD';
  return (BRANDS as readonly string[]).includes(b) ? b : 'OTHER';
}

/** Últimos 4 dígitos, ou '' se não vierem certos. */
export function normalizeLastFour(raw: unknown): string {
  const d = String(raw ?? '').replace(/\D/g, '').slice(-4);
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
 * Guarda o cartão da cobrança aprovada. O mesmo cartão (bandeira e final)
 * digitado de novo troca o cardToken pelo mais recente (a AbacatePay manda
 * usar sempre o último). Passou do limite: sai o usado há mais tempo.
 */
export async function saveCardFromCharge(
  db: Firestore,
  uid: string,
  env: CardEnv,
  charge: { cardToken?: unknown; brand?: unknown; lastFour?: unknown },
  now = new Date().toISOString(),
): Promise<SavedCardView | null> {
  const token = typeof charge.cardToken === 'string' ? charge.cardToken.trim() : '';
  const lastFour = normalizeLastFour(charge.lastFour);
  if (!token || token.length > 200 || !lastFour) return null;
  const brand = normalizeBrand(charge.brand);

  const existing = await docsOf(db, uid, env);
  const same = existing.find(d => {
    const c = d.data() as SavedCardDoc;
    return c.brand === brand && c.lastFour === lastFour;
  });
  if (same) {
    await same.ref.update({ tokenEnc: encryptPii(token), lastUsedAt: now });
    return toView(same.id, { ...(same.data() as SavedCardDoc), lastUsedAt: now });
  }

  const batch = db.batch();
  const views = existing.map(d => toView(d.id, d.data() as SavedCardDoc));
  if (views.length >= MAX_SAVED_CARDS) {
    // Sai o que não é padrão e foi usado há mais tempo.
    const oldest = views.filter(v => !v.isDefault).sort(byPreference).at(-1) ?? views.sort(byPreference).at(-1)!;
    batch.delete(db.collection(COLLECTION).doc(oldest.id));
  }
  const id = newId();
  const card: SavedCardDoc = {
    uid, env, tokenEnc: encryptPii(token), brand, lastFour, label: '',
    isDefault: !views.some(v => v.isDefault), createdAt: now, lastUsedAt: now,
  };
  batch.set(db.collection(COLLECTION).doc(id), card);
  await batch.commit();
  return toView(id, card);
}

/** cardToken para cobrar, só se o cartão é desta pessoa e deste ambiente. */
export async function savedCardToken(
  db: Firestore, uid: string, env: CardEnv, id: string,
): Promise<{ token: string; card: SavedCardView } | null> {
  if (!isCardId(id)) return null;
  const snap = await db.collection(COLLECTION).doc(id).get();
  const d = snap.data() as SavedCardDoc | undefined;
  if (!d || d.uid !== uid || d.env !== env) return null;
  const token = decryptPii(d.tokenEnc);
  return token ? { token, card: toView(snap.id, d) } : null;
}

export async function touchSavedCard(db: Firestore, id: string, now = new Date().toISOString()): Promise<void> {
  await db.collection(COLLECTION).doc(id).update({ lastUsedAt: now });
}

/** Muda apelido e/ou padrão. false se o cartão não é desta pessoa. */
export async function updateSavedCard(
  db: Firestore, uid: string, id: string, patch: { label?: string; isDefault?: boolean },
): Promise<boolean> {
  if (!isCardId(id)) return false;
  return db.runTransaction(async tx => {
    const ref = db.collection(COLLECTION).doc(id);
    const snap = await tx.get(ref);
    const d = snap.data() as SavedCardDoc | undefined;
    if (!d || d.uid !== uid) return false;
    const others = patch.isDefault
      ? (await tx.get(db.collection(COLLECTION).where('uid', '==', uid))).docs.filter(o => o.id !== id && (o.data() as SavedCardDoc).env === d.env)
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
    return { brand: c.brand, lastFour: c.lastFour, label: c.label, isDefault: c.isDefault, environment: c.env, createdAt: c.createdAt, lastUsedAt: c.lastUsedAt };
  });
}
