import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { alertEmailChangedOutside } from '@/lib/auth/accountAlerts';
import { checkAuthStamp } from '@/lib/auth/authStamp';
import { generateActionToken } from '@/lib/auth/authToken';
import { sendEmail } from '@/lib/email/send';
import { actionButtonEmailHtml } from '@/lib/email/templates';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { readJson } from '@/lib/platform/body';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyRecaptcha } from '@/lib/platform/recaptcha';
import { getClientIp, tooManyRequests, tooManyWaitMinutes } from '@/lib/platform/security';

const schema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  recaptchaToken: z.string().min(1).optional(),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';

// Resposta sempre igual, não revela se e-mail existe. Uma nova a cada
// chamada: o mesmo objeto só tem corpo para a primeira resposta da instância.
const OK = () => NextResponse.json({ ok: true });

/**
 * Tempo mínimo da resposta "ok". Sem conta, ela saía logo depois do
 * getUserByEmail; com conta, só depois de gravar o token e enviar o e-mail
 * (centenas de ms a mais), e o tempo dizia se o e-mail tinha conta. O envio
 * continua antes da resposta (depois dela o Cloud Run pode congelar a CPU e o
 * e-mail não sair): todas as respostas "ok" esperam até este piso.
 */
export const SEND_RESET_MIN_MS = 1500;

export async function POST(req: NextRequest) {
  const started = Date.now();
  const ok = async () => {
    const wait = SEND_RESET_MIN_MS - (Date.now() - started);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    return OK();
  };
  const ip = getClientIp(req);

  // Teto GLOBAL de envios por hora, independente de IP. É a defesa contra
  // spam/phishing em massa a partir do domínio da loja caso o IP seja forjado.
  if (!(await rateLimit('send-reset:global', 150, 60 * 60 * 1000))) {
    return tooManyRequests(
      rateLimitRetryAfter('send-reset:global'),
      'Estamos com muitos pedidos agora. Tente novamente em alguns minutos.',
    );
  }

  const ipKey = `send-reset:ip:${ip}`;
  if (!(await rateLimit(ipKey, 3, 15 * 60 * 1000))) {
    return tooManyWaitMinutes(ipKey, w => `Aguarde ${w} antes de tentar novamente.`);
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return ok(); // não revela erro

  const { email, recaptchaToken } = parsed.data;

  if (!(await verifyRecaptcha(recaptchaToken, 'send_reset'))) return ok(); // não revela erro

  const emailKey = `send-reset:email:${email}`;
  if (!(await rateLimit(emailKey, 3, 15 * 60 * 1000))) return ok(); // silencioso

  // Verifica se e-mail existe, mas responde igual de qualquer forma
  let firstName = 'você';
  try {
    const user = await adminAuth.getUserByEmail(email);
    if (user.disabled) return ok();
    // E-mail da conta trocado fora do site (lib/auth/authStamp.ts): o link
    // daria a conta a quem trocou. Responde igual e avisa o e-mail antigo.
    const recorded = (await adminDb.collection('users').doc(user.uid).get()).get('email');
    const account = await checkAuthStamp(adminDb, user, recorded);
    if (account.status === 'emailChanged') {
      await alertEmailChangedOutside({ uid: user.uid, email: account.email }, email);
      return ok();
    }
    firstName = (user.displayName || '').split(' ')[0] || 'você';
  } catch {
    // não existe, retorna OK mesmo assim (não revela)
    return ok();
  }

  const token = generateActionToken();
  const expiresAt = Date.now() + 15 * 60 * 1000;

  await adminDb.collection('password_resets').doc(email).set({
    email,
    token,
    expiresAt,
    attempts: 0,
    ip,
    createdAt: new Date().toISOString(),
  });

  const actionUrl = `${APP_URL}/redefinir-senha?email=${encodeURIComponent(email)}&token=${token}`;

  const html = actionButtonEmailHtml({
    greetingName: firstName,
    introText:
      'Recebemos um pedido para redefinir a senha da sua conta. Clique no botão abaixo para criar uma nova senha:',
    buttonLabel: 'Criar nova senha',
    actionUrl,
    expiryNote: 'Este link é válido por 15 minutos.',
    securityNote: '<strong>Não pediu isso?</strong> Ignore este e-mail. Sua senha continua a mesma.',
  });

  try {
    await sendEmail({
      to: email,
      subject: 'Redefinir sua senha | Mikma Lençóis',
      text: `Olá, ${firstName}!\n\nRecebemos um pedido para redefinir a senha da sua conta.\n\nClique no link abaixo para criar uma nova senha (válido por 15 minutos):\n${actionUrl}\n\nSe não pediu isso, ignore este e-mail.\n\nMikma Lençóis`,
      html,
      from: 'noreply',
    });
  } catch (err) {
    // Mesma resposta de sempre: um erro só aqui diria que o e-mail tem conta.
    console.error('[send-reset]', err);
  }

  return ok();
}
