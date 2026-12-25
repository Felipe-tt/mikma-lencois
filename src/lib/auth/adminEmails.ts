import 'server-only';

import { adminAuth, adminDb } from '@/lib/firebase/admin';

const PAGE_SIZE = 1000;
const MAX_PAGES = 5;

/**
 * E-mails dos admins, para os avisos de segurança. Antes só a primeira
 * página de 1000 contas era lida: cada convidado vira uma conta anônima e,
 * com a loja crescendo, o admin ficava de fora e não recebia o aviso.
 *
 * Junta quem está na coleção team (promovido pelo painel) com uma varredura
 * de até 5000 contas (o primeiro admin vem do script set-role e não passa
 * pela team). Vale sempre o custom claim da conta, nunca o documento.
 */
export async function adminEmails(): Promise<string[]> {
  const out = new Set<string>();
  const add = (u: { email?: string; disabled: boolean; customClaims?: Record<string, unknown> }) => {
    if (u.customClaims?.role === 'admin' && u.email && !u.disabled) out.add(u.email.toLowerCase());
  };

  try {
    const team = await adminDb.collection('team').where('role', '==', 'admin').get();
    const uids = team.docs.map(d => ({ uid: d.id }));
    for (let i = 0; i < uids.length; i += 100) {
      const { users } = await adminAuth.getUsers(uids.slice(i, i + 100));
      users.forEach(add);
    }
  } catch (err) {
    console.error('[adminEmails] equipe', err); // a varredura abaixo ainda acha os admins
  }

  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await adminAuth.listUsers(PAGE_SIZE, pageToken);
    res.users.forEach(add);
    pageToken = res.pageToken;
    if (!pageToken) break;
  }
  return [...out];
}
