import * as Sentry from '@sentry/nextjs';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { alertEmailChangedOutside } from '@/lib/auth/accountAlerts';
import { checkAccountByEmail } from '@/lib/auth/authStamp';
import { generateActionToken } from '@/lib/auth/authToken';
import { hashTicket, issueLoginTicket } from '@/lib/auth/loginTicket';
import { deviceLabel } from '@/lib/auth/passkeys';
import { checkPasswordServerSide } from '@/lib/auth/passwordCheck';
import { unusualLoginPlace } from '@/lib/auth/userDevices';
import { loginChallengeEmail, type LoginChallengeInfo } from '@/lib/email/loginChallengeEmail';
import { sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { readJson } from '@/lib/platform/body';
import { HONEY_LOGIN_EMAILS, triggerHoneytoken } from '@/lib/platform/honeytoken';
import { passwordLeaked } from '@/lib/platform/leakedCredentials';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { checkRecaptchaScore } from '@/lib/platform/recaptcha';
import { requestCountry, requestPlace } from '@/lib/platform/requestPlace';
import { getClientIp, tooManyRequests } from '@/lib/platform/security';
import { DEVICE_COOKIE } from '@/lib/staff/staffDevices';

const schema = z.object({
  email: z.string().email().max(256),
  password: z.string().min(1).max(256),
  recaptchaToken: z.string().min(1).optional(),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ipKey = `login:ip:${ip}`;
  if (!(await rateLimit(ipKey, 10, 15 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(ipKey), 'Muitas tentativas. Tente novamente em 15 minutos.');
  }

  try {
    const body = await readJson(req).catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });

    const { email, password, recaptchaToken } = parsed.data;
    const emailLower = email.toLowerCase();
    // Isca: e-mail de administrador que não existe. Responde como senha
    // errada e avisa a equipe (ver lib/platform/honeytoken.ts).
    if (HONEY_LOGIN_EMAILS.has(emailLower)) {
      await triggerHoneytoken({
        kind: 'login-isca',
        ip,
        userAgent: req.headers.get('user-agent'),
        detail: emailLower,
        country: req.headers.get('cf-ipcountry'),
      });
      return NextResponse.json({ error: 'E-mail ou senha incorretos.' }, { status: 400 });
    }
    // Por IP + e-mail: só o e-mail deixava qualquer pessoa travar o login
    // de outra (8 tentativas erradas com o e-mail dela). O limite por IP
    // acima continua segurando força bruta.
    const emailKey = `login:email:${ip}:${emailLower}`;
    if (!(await rateLimit(emailKey, 8, 15 * 60 * 1000))) {
      return tooManyRequests(rateLimitRetryAfter(emailKey), 'Muitas tentativas.');
    }

    let outcome = await checkRecaptchaScore(recaptchaToken, 'login');
    // Senha que já apareceu em vazamento público (a Cloudflare compara e
    // manda o header; ver infra-manutencao.yml): mesmo com reCAPTCHA bom,
    // pede a confirmação por e-mail. Quem só tem a senha vazada não entra.
    const leaked = passwordLeaked(req.headers.get('exposed-credential-check'));
    if (outcome === 'pass' && leaked) outcome = 'challenge';

    if (outcome === 'block') {
      return NextResponse.json(
        { error: 'Verificação de segurança falhou. Recarregue a página e tente novamente.' },
        { status: 400 },
      );
    }

    // A senha é conferida aqui: o ticket só sai para a senha certa. Sem
    // isso, dava para tirar o ticket com uma senha qualquer e entrar com a
    // vazada direto no Firebase (ver lib/auth/loginTicket.ts).
    const check = await checkPasswordServerSide(emailLower, password);
    // Mesma mensagem genérica de sempre: não revela se foi a senha ou o e-mail.
    // Conta desativada também: antes caía em 'unavailable' e recebia ok:true.
    if (check === 'wrong' || check === 'disabled') {
      return NextResponse.json({ error: 'E-mail ou senha incorretos.' }, { status: 400 });
    }
    if (check === 'unavailable') {
      if (outcome === 'challenge') {
        return NextResponse.json(
          { error: 'Não foi possível conferir agora. Tente de novo em alguns minutos.' },
          { status: 503 },
        );
      }
      // Sem conferir agora (rede, limite do Firebase): o login segue no
      // navegador, sem ticket; CPF e a conta pedem para entrar de novo, e a
      // equipe precisa saber.
      Sentry.captureMessage('Login sem ticket: o servidor não conseguiu conferir a senha no Firebase', 'warning');
      return NextResponse.json({ ok: true });
    }

    // Senha certa. A conta mudou fora do site (lib/auth/authStamp.ts)? Quem
    // tem a senha vazada podia trocá-la direto no Firebase e entrar aqui com
    // a nova, que não está em vazamento nenhum.
    const account = await checkAccountByEmail(adminDb, adminAuth, emailLower).catch(err => {
      console.error('[login] marca da conta', err);
      return null;
    });
    if (account?.status === 'emailChanged') {
      await alertEmailChangedOutside({ uid: account.uid, email: account.email }, emailLower);
      return NextResponse.json(
        { error: 'Por segurança, esta conta está travada. Fale com a gente para liberar.', code: 'account_locked' },
        { status: 403 },
      );
    }
    let reason: LoginChallengeInfo['reason'] | null =
      account?.status === 'changed' ? 'changed' : outcome === 'challenge' ? (leaked ? 'leaked' : 'suspicious') : null;
    // Aparelho que a conta não usa, de um país de onde ela nunca entrou (ou
    // pela rede Tor): confirma por e-mail antes de entrar (lib/auth/userDevices.ts).
    if (!reason && account) {
      const unusual = await unusualLoginPlace(
        adminDb,
        account.uid,
        req.cookies.get(DEVICE_COOKIE)?.value,
        requestCountry(req.headers),
      ).catch(err => {
        console.error('[login] país de costume', err);
        return false;
      });
      if (unusual) reason = 'newplace';
    }
    if (!reason) {
      // O ticket vai só para este navegador (ver lib/auth/loginTicket.ts).
      const ticket = await issueLoginTicket(adminDb, emailLower).catch(err => {
        console.error('[login] ticket', err);
        return undefined;
      });
      return NextResponse.json(ticket ? { ok: true, ticket } : { ok: true });
    }

    // Confirmação por e-mail: senha em vazamento, acesso fora do normal ou
    // senha trocada fora do site. A senha já foi conferida, então o e-mail
    // só sai para a dona da conta, nunca para quem errou o endereço.
    const challengeKey = `login-challenge:email:${emailLower}`;
    if (!(await rateLimit(challengeKey, 3, 15 * 60 * 1000))) {
      return tooManyRequests(
        rateLimitRetryAfter(challengeKey),
        'Muitas tentativas de confirmação. Aguarde alguns minutos.',
      );
    }

    const token = generateActionToken();
    // Id do desafio: só esta aba recebe. Consulta o andamento com ele e, depois
    // da confirmação, ele vira o ticket do login (quem só tem a senha não sabe
    // quando a dona da conta confirmou, nem tem o ticket).
    const challenge = generateActionToken();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 min

    await adminDb
      .collection('login_challenges')
      .doc(emailLower)
      .set({
        email: emailLower,
        token,
        challengeHash: hashTicket(challenge),
        expiresAt,
        attempts: 0,
        confirmed: false,
        reason,
        ip,
        createdAt: new Date().toISOString(),
      });

    // A página do link pede o clique em "Sim, fui eu" ou "Não fui eu": abrir
    // o link não confirma nada (antivírus de e-mail abre links sozinho).
    const confirmUrl = `${APP_URL}/confirmar-login?email=${encodeURIComponent(emailLower)}&token=${token}`;
    const mail = loginChallengeEmail({
      confirmUrl,
      denyUrl: `${confirmUrl}&acao=negar`,
      when: new Date(),
      device: deviceLabel(req.headers.get('user-agent')),
      place: requestPlace(req.headers),
      ip,
      reason,
    });

    try {
      await sendEmail({ to: emailLower, subject: mail.subject, text: mail.text, html: mail.html, from: 'noreply' });
    } catch (err) {
      console.error('[login] falha ao enviar e-mail de confirmação', err);
      return NextResponse.json(
        { error: 'Não conseguimos enviar o e-mail de confirmação. Tente novamente.' },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: false, requiresEmailChallenge: true, email: emailLower, challenge });
  } catch {
    return NextResponse.json({ error: 'Não foi possível concluir agora. Tente de novo.' }, { status: 500 });
  }
}
