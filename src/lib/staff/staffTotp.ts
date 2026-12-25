import 'server-only';

import type { UserRecord } from 'firebase-admin/auth';

import { deviceLabel, listPasskeys } from '@/lib/auth/passkeys';
import { emailLayout, emailParagraph, emailSection } from '@/lib/email/layout';
import { sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { escapeHtml } from '@/lib/shared/html';
import { securityRecipients } from '@/lib/staff/staffDevices';
import {
  APPROVED_FACTORS_CLAIM,
  TOTP_CUTOFF_MS,
  approvedFactorIds,
  usedFirebaseSecondFactor,
  type MfaClaims,
} from '@/lib/staff/staffMfa';
import { TIME_ZONE } from '@/lib/utils/format';

/**
 * App autenticador (TOTP) aprovado da equipe.
 *
 * O Firebase deixa quem tem só a senha cadastrar um TOTP pelo SDK do
 * cliente (multiFactor(u).enroll), sem passar por rota nossa. Por isso o
 * TOTP só vale como segunda etapa quando o id do fator está no claim mfaOk,
 * que só o servidor grava, em três casos:
 * - cadastro no painel numa sessão que já tinha a segunda etapa (passkey ou
 *   outro TOTP aprovado): o painel pede a intenção antes (startTotpIntent);
 * - conta da equipe sem passkey e sem TOTP aprovado (o primeiro fator é
 *   livre, como a primeira passkey em passkey/register);
 * - TOTP cadastrado antes de TOTP_CUTOFF_MS (quem já usava continua).
 * Fora disso o TOTP não vale, e a pessoa e os admins recebem um e-mail.
 */

/** Intenção de cadastro (sessão com segunda etapa) vale por 15 minutos. */
const INTENT_TTL_MS = 15 * 60_000;
/** Folga de relógio entre o nosso servidor e o do Firebase Auth. */
const CLOCK_SKEW_MS = 2 * 60_000;
const MAX_ALERTED = 20;

const stateRef = (uid: string) => adminDb.collection('staffMfa').doc(uid);

/** Resultado por uid + fator, para não chamar getUser a cada request. */
const cache = new Map<string, { ok: boolean; until: number }>();
const OK_TTL_MS = 10 * 60_000;
const DENY_TTL_MS = 60_000;

export function clearTotpCache() {
  cache.clear();
}

const totpFactors = (user: UserRecord) => (user.multiFactor?.enrolledFactors ?? []).filter(f => f.factorId === 'totp');

const beforeCutoff = (enrollmentTime: string | undefined) => {
  const t = Date.parse(enrollmentTime ?? '');
  return Number.isFinite(t) && t < TOTP_CUTOFF_MS;
};

/** Fatores aprovados que ainda estão cadastrados (claim ou anteriores ao corte). */
function approvedEnrolled(user: UserRecord): string[] {
  const claim = approvedFactorIds(user.customClaims);
  return totpFactors(user)
    .filter(f => claim.includes(f.uid) || beforeCutoff(f.enrollmentTime))
    .map(f => f.uid);
}

/** Conta sem passkey e sem TOTP aprovado: o primeiro TOTP é livre. */
async function firstFactorFree(user: UserRecord, factorId: string): Promise<boolean> {
  if (approvedEnrolled(user).some(id => id !== factorId)) return false;
  return (await listPasskeys(user.uid)).length === 0;
}

/** Grava o fator no claim, junto dos aprovados que seguem cadastrados. */
async function approve(user: UserRecord, factorId: string): Promise<void> {
  const enrolled = new Set(totpFactors(user).map(f => f.uid));
  const keep = approvedFactorIds(user.customClaims).filter(id => enrolled.has(id) && id !== factorId);
  const claims = (user.customClaims ?? {}) as Record<string, unknown>;
  await adminAuth.setCustomUserClaims(user.uid, { ...claims, [APPROVED_FACTORS_CLAIM]: [...keep, factorId] });
  for (const key of cache.keys()) if (key.startsWith(`${user.uid}:`)) cache.delete(key);
}

interface RequestInfo {
  ip: string;
  userAgent: string | null;
  place?: string | null;
}

type Decoded = MfaClaims & { uid: string; email?: string; role?: unknown };

/**
 * Token da equipe com um segundo fator do Firebase que não está no claim:
 * aprova se for anterior ao corte ou o primeiro fator da conta (o token
 * pode estar velho, então confere o claim atual também). Senão, avisa por
 * e-mail (uma vez por fator) e recusa.
 */
export async function reviewSecondFactor(decoded: Decoded, info: RequestInfo): Promise<boolean> {
  if (!usedFirebaseSecondFactor(decoded)) return false;
  const factorId = decoded.firebase!.second_factor_identifier!;
  const key = `${decoded.uid}:${factorId}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;

  const user = await adminAuth.getUser(decoded.uid);
  const factor = totpFactors(user).find(f => f.uid === factorId);
  let ok = false;
  if (factor) {
    if (approvedFactorIds(user.customClaims).includes(factorId)) ok = true;
    else if (beforeCutoff(factor.enrollmentTime)) {
      await approve(user, factorId);
      ok = true;
    } else if (await firstFactorFree(user, factorId)) {
      await approve(user, factorId);
      await notifyTotp('approved', decoded, info).catch(err => console.error('[staffTotp] aviso falhou:', err));
      ok = true;
    }
  }
  if (!ok) {
    await alertUnapproved(decoded, factorId, info).catch(err => console.error('[staffTotp] alerta falhou:', err));
  }
  cache.set(key, { ok, until: Date.now() + (ok ? OK_TTL_MS : DENY_TTL_MS) });
  return ok;
}

/** Sessão com a segunda etapa vai cadastrar um TOTP (a rota confere a sessão). */
export async function startTotpIntent(uid: string): Promise<void> {
  await stateRef(uid).set({ intentAt: Date.now() }, { merge: true });
}

/**
 * Depois do enroll no cliente: aprova o fator novo se houver intenção
 * válida (consumida aqui, vale para um fator só) e ele foi cadastrado depois
 * dela; ou se for o primeiro fator da conta / anterior ao corte.
 */
export async function approveEnrolledTotp(decoded: Decoded, factorId: string, info: RequestInfo): Promise<boolean> {
  const user = await adminAuth.getUser(decoded.uid);
  const factor = totpFactors(user).find(f => f.uid === factorId);
  if (!factor) return false;
  if (approvedFactorIds(user.customClaims).includes(factorId)) return true;

  const enrolledAt = Date.parse(factor.enrollmentTime ?? '');
  const intentOk = await adminDb.runTransaction(async tx => {
    const ref = stateRef(decoded.uid);
    const snap = await tx.get(ref);
    const at = snap.exists ? Number(snap.data()?.intentAt) : NaN;
    if (!Number.isFinite(at) || Date.now() - at > INTENT_TTL_MS || !(enrolledAt >= at - CLOCK_SKEW_MS)) return false;
    tx.set(ref, { intentAt: null }, { merge: true });
    return true;
  });

  if (intentOk || beforeCutoff(factor.enrollmentTime) || (await firstFactorFree(user, factorId))) {
    await approve(user, factorId);
    await notifyTotp('approved', decoded, info).catch(err => console.error('[staffTotp] aviso falhou:', err));
    return true;
  }
  await alertUnapproved(decoded, factorId, info).catch(err => console.error('[staffTotp] alerta falhou:', err));
  return false;
}

/** Um e-mail por fator não aprovado (a lista fica em staffMfa/{uid}, só do servidor). */
async function alertUnapproved(decoded: Decoded, factorId: string, info: RequestInfo): Promise<void> {
  const fresh = await adminDb.runTransaction(async tx => {
    const ref = stateRef(decoded.uid);
    const snap = await tx.get(ref);
    const alerted: string[] = snap.exists ? (snap.data()?.alerted ?? []) : [];
    if (alerted.includes(factorId)) return false;
    tx.set(ref, { alerted: [...alerted, factorId].slice(-MAX_ALERTED) }, { merge: true });
    return true;
  });
  if (fresh) await notifyTotp('blocked', decoded, info);
}

async function notifyTotp(kind: 'approved' | 'blocked', decoded: Decoded, info: RequestInfo): Promise<void> {
  const to = await securityRecipients(decoded.email, true);
  if (to.length === 0) return;
  const when = new Date().toLocaleString('pt-BR', {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const place = info.place || 'local desconhecido';
  const label = deviceLabel(info.userAgent);
  const account = `${decoded.email ?? decoded.uid} (${decoded.role === 'admin' ? 'admin' : 'vendedor'})`;
  const blocked = kind === 'blocked';
  const title = blocked ? 'App autenticador bloqueado' : 'App autenticador ligado';
  const lead = blocked
    ? `Alguém entrou na conta <strong>${escapeHtml(account)}</strong> com um app autenticador cadastrado por fora do painel. Ele não vale como verificação em duas etapas e o acesso foi recusado.`
    : `Um app autenticador foi ligado na conta <strong>${escapeHtml(account)}</strong>. A partir de agora ele vale como verificação em duas etapas.`;
  const html = emailLayout(
    emailSection({
      eyebrow: 'Segurança da equipe',
      title,
      html: [
        emailParagraph(lead),
        emailParagraph(
          `<strong>Quando:</strong> ${escapeHtml(when)}<br><strong>Aparelho:</strong> ${escapeHtml(label)}<br><strong>De onde:</strong> ${escapeHtml(place)} (IP ${escapeHtml(info.ip)})`,
        ),
        emailParagraph(
          `<strong>${blocked ? 'Não foi você?' : 'Não reconhece?'}</strong> Troque a senha dessa conta agora e desligue o app autenticador desconhecido no Painel, em Segurança.`,
          { muted: true },
        ),
      ].join(''),
    }),
    {
      replyHint: false,
      footerNote: 'E-mail automático de segurança da equipe.',
      preheader: `${title}: ${decoded.email ?? 'conta da equipe'}`,
    },
  );
  const text = `${title} na conta ${account} em ${when}, ${label}, ${place} (IP ${info.ip}). Não reconhece? Troque a senha agora e desligue o app autenticador desconhecido no Painel, em Segurança.`;
  const subject = blocked
    ? 'Alerta: app autenticador desconhecido na conta da Mikma'
    : 'App autenticador ligado na conta da Mikma';
  await Promise.allSettled(to.map(addr => sendEmail({ to: addr, subject, text, html })));
}
