import { userMessage } from '@/lib/platform/userMessage';

const FALLBACK = 'Não foi possível entrar. Tente de novo.';

/**
 * Texto do erro de login e o campo a que ele se refere (para o foco e o
 * aria-invalid). O mesmo na página /entrar e no modal: o modal tinha a sua
 * cópia, que passava a mensagem pelo userMessage antes de comparar, e os
 * códigos "auth/..." do Firebase nunca batiam.
 */
export function loginError(err: unknown): { message: string; field: '' | 'email' | 'password' } {
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('Muitas tentativas')) return { message: msg, field: '' };
  if (
    // O servidor responde assim para e-mail sem conta e para senha errada.
    msg.includes('E-mail ou senha incorretos') ||
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return { message: 'E-mail ou senha incorretos. Confira e tente de novo.', field: 'password' };
  }
  if (msg.includes('auth/too-many-requests')) {
    return { message: 'Muitas tentativas. Tente novamente em alguns minutos.', field: '' };
  }
  if (msg.includes('auth/network-request-failed')) {
    return { message: 'Sem conexão. Verifique sua internet e tente de novo.', field: '' };
  }
  if (msg.includes('auth/user-disabled')) {
    return { message: 'Esta conta está desativada. Fale com a loja pelo WhatsApp.', field: '' };
  }
  if (msg.includes('auth/invalid-email')) return { message: 'Confira o e-mail digitado.', field: 'email' };
  // Nunca mostra texto cru do Firebase ("Firebase: Error (auth/...)").
  if (!msg || /^(Firebase|auth\/)/i.test(msg)) return { message: FALLBACK, field: '' };
  return { message: userMessage(err, FALLBACK), field: '' };
}
