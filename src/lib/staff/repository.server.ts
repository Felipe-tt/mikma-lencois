import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Quem da equipe abriu o CPF e o telefone de quem, e quando (LGPD, art. 37). */
export async function logPiiAccess(entry: { by: string; customer: string; at: string }) {
  await adminDb.collection(COLLECTIONS.piiAccessLog).add(entry);
}

// ---------------------------------------------------------------------------
// equipe (painel)

/** Quem tem acesso ao painel, do mais recente para o mais antigo (só exibição). */
export const listTeam = () => adminDb.collection(COLLECTIONS.team).orderBy('addedAt', 'desc').get();

export async function saveTeamMember(uid: string, data: Record<string, unknown>) {
  await adminDb.collection(COLLECTIONS.team).doc(uid).set(data, { merge: true });
}

export async function removeTeamMember(uid: string) {
  await adminDb.collection(COLLECTIONS.team).doc(uid).delete();
}

/**
 * Marca que faz as regras do banco recusarem todo token de login anterior
 * a ela (papel tirado ou rebaixado). Nunca é apagada.
 */
export async function markStaffRevoked(uid: string, data: Record<string, unknown>) {
  await adminDb.collection(COLLECTIONS.staffRevoked).doc(uid).set(data);
}
