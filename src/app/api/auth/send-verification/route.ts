import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { generateActionToken } from '@/lib/auth/authToken';
import { sendEmail } from '@/lib/email/send';
import { actionButtonEmailHtml } from '@/lib/email/templates';
import { adminDb, adminAuth } from '@/lib/firebase/admin';
import { authErrorCode } from '@/lib/firebase/authErrors';
import { readJson } from '@/lib/platform/body';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyRecaptcha } from '@/lib/platform/recaptcha';
import { getClientIp, tooManyRequests, tooManyWaitMinutes } from '@/lib/platform/security';
import { checkEmailDeliverability } from '@/lib/validation/emailDeliverability';
import { validateName, validateEmail } from '@/lib/validation/signup';

const schema = z.object({
  name: z
    .string()
    .max(200)
    .transform((v, ctx) => {
      const r = validateName(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value;
    }),
  email: z
    .string()
    .max(320)
    .transform((v, ctx) => {
      const r = validateEmail(v);
      if (!r.ok) {
        ctx.addIssue({ code: 'custom', message: r.error });
        return z.NEVER;
      }
      return r.value;
    }),
  recaptchaToken: z.string().min(1).optional(),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  // Teto GLOBAL de envios por hora, independente de IP. É a defesa contra
  // spam/phishing em massa a partir do domínio da loja caso o IP seja forjado.
  if (!(await rateLimit('send-verify:global', 150, 60 * 60 * 1000))) {
    return tooManyRequests(
      rateLimitRetryAfter('send-verify:global'),
      'Estamos com muitos pedidos agora. Tente novamente em alguns minutos.',
    );
  }

  // Rate limit: 3 envios por IP por 15 min
  const ipKey = `send-verify:ip:${ip}`;
  if (!(await rateLimit(ipKey, 3, 15 * 60 * 1000))) {
    return tooManyWaitMinutes(ipKey);
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' }, { status: 400 });
  }

  const { name, email, recaptchaToken } = parsed.data;
  const firstName = name.split(' ')[0];

  if (!(await verifyRecaptcha(recaptchaToken, 'send_verification'))) {
    return NextResponse.json(
      { error: 'Verificação de segurança falhou. Recarregue a página e tente novamente.' },
      { status: 400 },
    );
  }

  // Rate limit por e-mail também
  const emailKey = `send-verify:email:${email}`;
  if (!(await rateLimit(emailKey, 3, 15 * 60 * 1000))) {
    return tooManyRequests(
      rateLimitRetryAfter(emailKey),
      'Já enviamos um link para este e-mail. Aguarde alguns minutos.',
    );
  }

  // Descartável, domínio sem MX ou caixa inexistente (verificador opcional).
  // Roda depois do rate limit e do reCAPTCHA para bots não gastarem créditos.
  const deliverability = await checkEmailDeliverability(email);
  if (!deliverability.ok) {
    return NextResponse.json({ error: deliverability.error }, { status: 400 });
  }

  // Verifica se e-mail já está cadastrado, mas a resposta HTTP é sempre
  // a mesma independente do resultado (ok:true), pra não permitir
  // enumerar quais e-mails têm conta. Se já existir, avisamos por e-mail
  // (que só o dono da caixa de entrada vê), não pela resposta da API.
  let alreadyRegistered = false;
  try {
    await adminAuth.getUserByEmail(email);
    alreadyRegistered = true;
  } catch (e: unknown) {
    // auth/user-not-found = não existe, pode prosseguir com o cadastro normal
    const code = authErrorCode(e);
    if (code !== 'auth/user-not-found') {
      // Sem este log, uma falha de credencial/permissão do Admin SDK ficava invisível.
      console.error(
        '[send-verification] getUserByEmail falhou',
        code ?? 'sem-codigo',
        e instanceof Error ? e.message : String(e),
      );
      return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
    }
  }

  if (alreadyRegistered) {
    const html = actionButtonEmailHtml({
      greetingName: firstName,
      introText: `Você tentou criar uma conta na <strong>Mikma Lençóis</strong> com este e-mail, mas já existe uma conta cadastrada com ele. Clique no botão abaixo para entrar:`,
      buttonLabel: 'Entrar na minha conta',
      actionUrl: `${APP_URL}/entrar`,
      expiryNote: 'Esqueceu sua senha? Você pode redefini-la na tela de login.',
      securityNote:
        '<strong>Não foi você?</strong> Pode ignorar este e-mail com segurança, ninguém acessará sua conta sem a senha.',
    });
    try {
      await sendEmail({
        to: email,
        subject: 'Você já tem uma conta | Mikma Lençóis',
        text: `Olá, ${firstName}!\n\nVocê tentou criar uma conta na Mikma Lençóis com este e-mail, mas já existe uma conta cadastrada.\n\nEntre em: ${APP_URL}/entrar\n\nSe não foi você, ignore este e-mail.\n\nMikma Lençóis`,
        html,
        from: 'noreply',
      });
    } catch (err) {
      console.error('[send-verification] falha ao enviar aviso de conta existente', err);
      // Não propaga o erro para a resposta, resposta continua idêntica ao caso de sucesso
    }
    return NextResponse.json({ ok: true });
  }

  // Gera token de verificação (substitui o código de 6 dígitos por um
  // link de uso único, sem nada para o usuário digitar).
  const token = generateActionToken();
  const expiresAt = Date.now() + 15 * 60 * 1000; // 15 min

  await adminDb.collection('email_verifications').doc(email).set({
    name,
    email,
    token,
    expiresAt,
    attempts: 0,
    ip,
    createdAt: new Date().toISOString(),
  });

  const actionUrl = `${APP_URL}/confirmar-email?email=${encodeURIComponent(email)}&token=${token}`;

  const html = actionButtonEmailHtml({
    greetingName: firstName,
    introText: `Você pediu para criar uma conta na <strong>Mikma Lençóis</strong>. Clique no botão abaixo para confirmar que este e-mail é seu:`,
    buttonLabel: 'Confirmar meu e-mail',
    actionUrl,
    expiryNote: 'Este link é válido por 15 minutos.',
    securityNote:
      '<strong>Não pediu isso?</strong> Pode ignorar este e-mail. Ninguém acessará sua conta sem clicar no link.',
  });

  try {
    await sendEmail({
      to: email,
      subject: 'Confirme seu e-mail | Mikma Lençóis',
      text: `Olá, ${firstName}!\n\nVocê pediu para criar uma conta na Mikma Lençóis.\n\nClique no link abaixo para confirmar seu e-mail (válido por 15 minutos):\n${actionUrl}\n\nSe não pediu isso, ignore este e-mail.\n\nMikma Lençóis`,
      html,
      from: 'noreply',
    });
  } catch (err) {
    console.error('[send-verification]', err);
    return NextResponse.json({ error: 'Não conseguimos enviar o e-mail. Tente novamente.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
