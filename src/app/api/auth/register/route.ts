import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { saveAuthStamp } from '@/lib/auth/authStamp';
import { issueLoginTicket } from '@/lib/auth/loginTicket';
import { createUserProfile, deleteEmailVerification, getEmailVerificationSnap } from '@/lib/auth/repository.server';
import { registerSchema } from '@/lib/auth/schema';
import { LEGAL_VERSION } from '@/lib/content/legal';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { CPF_IN_OTHER_ACCOUNT, CPF_IN_OTHER_ACCOUNT_CODE, cpfInOtherAccount } from '@/lib/orders/cpfDono';
import { readJson } from '@/lib/platform/body';
import { piiPatch } from '@/lib/platform/piiCrypto';
import { rateLimit } from '@/lib/platform/rateLimit';
import { verifyRecaptcha } from '@/lib/platform/recaptcha';
import { esperarRespostaMinima } from '@/lib/platform/respostaMinima';
import { sameSecret } from '@/lib/platform/sameSecret';
import { getClientIp, tooManyWaitMinutes } from '@/lib/platform/security';
import { sanitizeDisplayName } from '@/lib/shared/html';
import { checkPassword } from '@/lib/validation/password';

/** Piso da conferência do CPF: com ou sem dona, o mesmo tempo. */
const CPF_CHECK_MIN_MS = 900;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  if (!(await rateLimit(`register:${ip}`, 5, 60 * 60 * 1000))) {
    return tooManyWaitMinutes(`register:${ip}`, w => `Muitas tentativas. Tente novamente em ${w}.`);
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' }, { status: 400 });
  }

  const { email, password, phone, cpf, token, recaptchaToken } = parsed.data;

  if (!(await verifyRecaptcha(recaptchaToken, 'register'))) {
    return NextResponse.json(
      { error: 'Verificação de segurança falhou. Recarregue a página e tente novamente.' },
      { status: 400 },
    );
  }

  // ── Exige verificação prévia do e-mail ──────────────────────────────────
  const verifySnap = await getEmailVerificationSnap(email);

  if (!verifySnap.exists) {
    return NextResponse.json({ error: 'Confirme seu e-mail antes de criar a conta.' }, { status: 403 });
  }

  const vData = verifySnap.data()!;

  if (!vData.verified) {
    return NextResponse.json({ error: 'E-mail não confirmado. Clique no link enviado por e-mail.' }, { status: 403 });
  }

  if (!sameSecret(vData.token, token)) {
    return NextResponse.json({ error: 'Link de confirmação inválido. Comece o cadastro novamente.' }, { status: 403 });
  }

  if (Date.now() > vData.expiresAt + 30 * 60 * 1000) {
    // Dá 30 min extras após verificar para preencher o cadastro
    await deleteEmailVerification(email);
    return NextResponse.json({ error: 'Sessão expirada. Comece o cadastro novamente.' }, { status: 403 });
  }

  const name: string = sanitizeDisplayName(vData.name) || 'Cliente';

  // Tamanho, força (zxcvbn pt-br), senhas vazadas (HIBP) e termos do contexto.
  const passwordReport = await checkPassword(password, { email, name });
  if (!passwordReport.ok) {
    return NextResponse.json({ error: passwordReport.error }, { status: 400 });
  }

  // CPF que já é de outra conta com compra paga (lib/orders/cpfDono.ts):
  // não entra numa conta nova. Sem dizer de quem é.
  if (cpf) {
    const started = Date.now();
    const takenByOther = await cpfInOtherAccount(cpf, '');
    await esperarRespostaMinima(started, CPF_CHECK_MIN_MS);
    if (takenByOther) {
      return NextResponse.json(
        { error: CPF_IN_OTHER_ACCOUNT, field: 'cpf', code: CPF_IN_OTHER_ACCOUNT_CODE },
        { status: 409 },
      );
    }
  }

  try {
    // A senha fica SÓ no Firebase Auth (hash irreversível gerenciado pelo
    // Google). Não guardamos cópia no Firestore: nenhum código a lia, e o
    // documento users/{uid} é legível pela equipe.
    const userRecord = await adminAuth.createUser({
      email,
      password,
      displayName: name,
      emailVerified: true, // já verificamos por código
    });

    await adminAuth.setCustomUserClaims(userRecord.uid, { role: 'buyer' });

    await createUserProfile(userRecord.uid, {
      uid: userRecord.uid,
      name,
      email,
      role: 'buyer',
      emailVerified: true,
      // CPF e telefone criptografados (ver lib/platform/piiCrypto.ts).
      ...piiPatch({ cpf, phone }, { newDoc: true }),
      lgpdConsent: { date: new Date().toISOString(), version: LEGAL_VERSION, ip },
      createdAt: new Date().toISOString(),
    });

    // Remove verificação usada
    await deleteEmailVerification(email);
    // A conta nasce com a marca (lib/auth/authStamp.ts).
    await saveAuthStamp(adminDb, userRecord).catch(err => console.error('[register] marca', err));
    // O navegador entra em seguida com a senha que acabou de criar.
    const ticket = await issueLoginTicket(adminDb, email).catch(err => {
      console.error('[register] ticket', err);
      return undefined;
    });

    return NextResponse.json(ticket ? { success: true, ticket } : { success: true }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('email-already-exists')) {
      return NextResponse.json({ error: 'Este e-mail já está cadastrado.' }, { status: 409 });
    }
    console.error('[register]', error);
    return NextResponse.json({ error: 'Erro ao criar conta. Tente novamente.' }, { status: 500 });
  }
}
