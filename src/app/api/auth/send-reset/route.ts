import { plural } from '@/lib/plural';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/security';
import { sendEmail } from '@/lib/email';
import { generateActionToken } from '@/lib/auth-token';
import { actionButtonEmailHtml } from '@/lib/email-templates';
import { verifyRecaptcha } from '@/lib/recaptcha';
import { checkAuthStamp } from '@/lib/auth/authStamp';
import { alertEmailChangedOutside } from '@/lib/auth/accountAlerts';
import { readJson } from '@/lib/body';

const schema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  recaptchaToken: z.string().min(1).optional(),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';

// Resposta sempre igual, não revela se e-mail existe
const OK = NextResponse.json({ ok: true });

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  // Teto GLOBAL de envios por hora, independente de IP. É a defesa contra
  // spam/phishing em massa a partir do domínio da loja caso o IP seja forjado.
  if (!await rateLimit('send-reset:global', 150, 60 * 60 * 1000)) return tooManyRequests(rateLimitRetryAfter('send-reset:global'), 'Estamos com muitos pedidos agora. Tente novamente em alguns minutos.');

  const ipKey = `send-reset:ip:${ip}`;
  if (!await rateLimit(ipKey, 3, 15 * 60 * 1000)) {
    const wait = Math.ceil(rateLimitRetryAfter(ipKey) / 60000);
    return NextResponse.json({ error: `Aguarde ${plural(wait, 'minuto', 'minutos')} antes de tentar novamente.` }, { status: 429 });
  }

  let body: unknown;
  try { body = await readJson(req); } catch { return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 }); }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return OK; // não revela erro

  const { email, recaptchaToken } = parsed.data;

  if (!await verifyRecaptcha(recaptchaToken, 'send_reset')) return OK; // não revela erro

  const emailKey = `send-reset:email:${email}`;
  if (!await rateLimit(emailKey, 3, 15 * 60 * 1000)) return OK; // silencioso

  // Verifica se e-mail existe, mas responde igual de qualquer forma
  let firstName = 'você';
  try {
    const user = await adminAuth.getUserByEmail(email);
    if (user.disabled) return OK;
    // E-mail da conta trocado fora do site (lib/auth/authStamp.ts): o link
    // daria a conta a quem trocou. Responde igual e avisa o e-mail antigo.
    const recorded = (await adminDb.collection('users').doc(user.uid).get()).get('email');
    const account = await checkAuthStamp(adminDb, user, recorded);
    if (account.status === 'emailChanged') {
      await alertEmailChangedOutside({ uid: user.uid, email: account.email }, email);
      return OK;
    }
    firstName = (user.displayName || '').split(' ')[0] || 'você';
  } catch {
    // não existe, retorna OK mesmo assim (não revela)
    return OK;
  }

  const token = generateActionToken();
  const expiresAt = Date.now() + 15 * 60 * 1000;

  await adminDb.collection('password_resets').doc(email).set({
    email, token, expiresAt, attempts: 0, ip,
    createdAt: new Date().toISOString(),
  });

  const actionUrl = `${APP_URL}/redefinir-senha?email=${encodeURIComponent(email)}&token=${token}`;

  const html = actionButtonEmailHtml({
    greetingName: firstName,
    introText: 'Recebemos um pedido para redefinir a senha da sua conta. Clique no botão abaixo para criar uma nova senha:',
    buttonLabel: 'Criar nova senha',
    actionUrl,
    expiryNote: 'Este link é válido por 15 minutos.',
    securityNote: '<strong>Não pediu isso?</strong> Ignore este e-mail. Sua senha continua a mesma.',
  });

  try {
    await sendEmail({
      to: email,
      subject: 'Redefinir sua senha, Mikma Lençóis',
      text: `Olá, ${firstName}!\n\nRecebemos um pedido para redefinir a senha da sua conta.\n\nClique no link abaixo para criar uma nova senha (válido por 15 minutos):\n${actionUrl}\n\nSe não pediu isso, ignore este e-mail.\n\nMikma Lençóis`,
      html,
      from: 'noreply',
    });
  } catch (err) {
    // Mesma resposta de sempre: um erro só aqui diria que o e-mail tem conta.
    console.error('[send-reset]', err);
  }

  return OK;
}
