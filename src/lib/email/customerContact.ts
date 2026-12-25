import { adminAuth, adminDb } from '@/lib/firebase/admin';

/** Primeiro nome para o "Olá, Maria" dos e-mails ("cliente" se não houver). */
function firstNameOf(name: unknown): string {
  return String(name ?? '').split(' ')[0] || 'cliente';
}

/**
 * Para onde mandar o e-mail de um pedido: o e-mail do perfil ou, se faltar,
 * o da conta. null quando não há nenhum (conta removida). userData vai junto
 * para quem precisa de mais campos do perfil (link de convidado, etc.).
 */
export async function customerContact(
  userId: string,
): Promise<{ email: string; firstName: string; userData: Record<string, unknown> } | null> {
  const userData = (await adminDb.collection('users').doc(userId).get()).data() ?? {};
  let email = userData.email as string | undefined;
  if (!email) {
    try {
      email = (await adminAuth.getUser(userId)).email ?? undefined;
    } catch {
      /* conta removida */
    }
  }
  if (!email) return null;
  return { email, firstName: firstNameOf(userData.name ?? userData.displayName), userData };
}
