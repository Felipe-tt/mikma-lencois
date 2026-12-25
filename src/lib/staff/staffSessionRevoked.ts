import 'server-only';

import { staffSessionIssuedAt, type StaffSessionPayload } from '@/lib/staff/staffSession';

/**
 * O cookie da equipe (lib/staff/staffSession.ts) vale 7 dias e só serve para pular
 * a tela de manutenção. Quem saía da equipe seguia vendo a loja durante a
 * manutenção até ele vencer. Aqui ele perde o valor se foi emitido antes da
 * marca staffRevoked/{uid} (gravada ao tirar alguém da equipe ou rebaixar um
 * admin; ver /api/painel/team). O login seguinte emite um cookie novo.
 *
 * Só é consultado com a manutenção ligada e cookie válido (poucas leituras),
 * com cache de 1 min por conta. Se a leitura falhar, o cookie continua
 * valendo: o pior caso é ver a loja na manutenção, e barrar a equipe por uma
 * falha do banco seria pior.
 */
const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 500;
/** Hora da marca em ms; null quando não há marca. */
const cache = new Map<string, { at: number | null; expiresAt: number }>();

type MarkReader = (uid: string) => Promise<number | null>;

const readMark: MarkReader = async uid => {
  const { adminDb } = await import('@/lib/firebase/admin');
  const snap = await adminDb.collection('staffRevoked').doc(uid).get();
  if (!snap.exists) return null;
  const at = snap.get('at') as { toMillis?: () => number } | undefined;
  // Marca sem hora: vale como revogação.
  return typeof at?.toMillis === 'function' ? at.toMillis() : Number.POSITIVE_INFINITY;
};

export async function staffSessionRevoked(
  session: Pick<StaffSessionPayload, 'uid' | 'exp' | 'iat'>,
  read: MarkReader = readMark,
): Promise<boolean> {
  const now = Date.now();
  let entry = cache.get(session.uid);
  if (!entry || entry.expiresAt <= now) {
    try {
      entry = { at: await read(session.uid), expiresAt: now + CACHE_TTL_MS };
    } catch (err) {
      console.error('[staffSession] marca de revogação', err);
      return false;
    }
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(session.uid, entry);
  }
  return entry.at !== null && staffSessionIssuedAt(session) * 1000 <= entry.at;
}

/** Só para os testes. */
export function clearStaffSessionRevokedCache(): void {
  cache.clear();
}
