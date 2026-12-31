import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';

/**
 * Pede o link de senha nova. O servidor responde "ok" com ou sem conta, então
 * mostrar a recusa (sem rede, muitos pedidos) não revela nada: lança o texto
 * dela, e a tela só diz "Veja seu e-mail" quando o pedido foi aceito.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const recaptchaToken = await getRecaptchaToken('send_reset');
  const res = await fetch('/api/auth/send-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), recaptchaToken }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
}
