import { createHash, randomBytes, timingSafeEqual } from 'crypto';

import { FieldValue } from 'firebase-admin/firestore';

import { adminEmails } from '@/lib/auth/adminEmails';
import { BASE_URL, emailCta, emailLayout, emailParagraph, emailSignature } from '@/lib/email/layout';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { escapeHtml } from '@/lib/shared/html';
import { TIME_ZONE } from '@/lib/utils/format';

import { percent, type NfeConfig } from './config';

/**
 * Alíquotas do IBS e da CBS do Simples pela contabilidade (NT 2026.005).
 * A alíquota efetiva muda todo mês (depende do faturamento dos últimos 12
 * meses, que o site não vê inteiro). No começo de cada mês o site manda um
 * link para a contabilidade digitar as duas; sem resposta, lembra no dia 5
 * e no dia 10 (este também avisa os admins). Enquanto isso as notas seguem
 * com as alíquotas do mês anterior: nunca param por causa disso.
 *
 * Tudo fica em nfePrivado/contabilidade, que só o servidor lê (o e-mail da
 * contabilidade não vai para as settings, que são públicas). O link leva um
 * segredo aleatório; no banco fica só o hash dele.
 */

export const contabilDoc = () => adminDb.collection('nfePrivado').doc('contabilidade');
/** Dias de validade do link: cobre o mês e o atraso. */
const LINK_DAYS = 45;
/** Dias do mês (Brasília) em que sai o e-mail, o 1º lembrete e o último. */
const SEND_DAYS = [1, 5, 10];
const HISTORY_MAX = 24;

export interface ContabilState {
  email?: string;
  tokenHash?: string;
  /** Mês (AAAA-MM) das alíquotas que o link pede. */
  tokenMonth?: string;
  tokenExpiresAt?: number;
  /** Quantos e-mails já foram para o mês do link (1 = o primeiro). */
  sends?: number;
  lastSentAt?: number;
  /** Último mês preenchido pela contabilidade. */
  filledMonth?: string;
  filledAt?: number;
  history?: Array<{ month: string; ibs: string; cbs: string; at: number; by: string }>;
}

/** Ano-mês e dia em Brasília (a virada do mês é a de lá, não a UTC). */
export function brMonth(now: number): { month: string; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return { month: `${get('year')}-${get('month')}`, day: Number(get('day')) };
}

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
/** "2027-03" para "março de 2027". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-');
  return `${MESES[Number(m) - 1] ?? m} de ${y}`;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/**
 * O que o cron faz hoje: 'enviar' (primeiro e-mail do mês), 'lembrar'
 * (dia 5 ou 10 sem resposta) ou nada. Só para Simples (CRT 1), com e-mail
 * cadastrado e a partir do mês em que a nota passa a levar o IBS e a CBS.
 */
export function contabilAction(
  state: ContabilState,
  config: Pick<NfeConfig, 'crt' | 'rtcInicio'>,
  now: number,
): 'enviar' | 'lembrar' | null {
  if (config.crt !== 1 || !state.email) return null;
  const { month, day } = brMonth(now);
  if (month < config.rtcInicio.slice(0, 7)) return null;
  if (state.filledMonth === month) return null;
  if (state.tokenMonth !== month) return 'enviar';
  if ((state.sends ?? 0) >= SEND_DAYS.length) return null;
  // Lembra num dia marcado (5 ou 10) que veio depois do último envio: se o
  // primeiro saiu no dia 7 (e-mail cadastrado no meio do mês), o próximo é
  // no dia 10, não no mesmo dia.
  const last = state.lastSentAt ? brMonth(state.lastSentAt) : null;
  const lastDay = last?.month === month ? last.day : 0;
  return SEND_DAYS.some(d => d > lastDay && d <= day) ? 'lembrar' : null;
}

/** Link novo (o anterior para de valer) para as alíquotas do mês. */
export function newLink(month: string, now: number): { token: string; url: string; fields: Partial<ContabilState> } {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    // No fragmento (#): não vai para o servidor, logs, cache nem Referer.
    url: `${BASE_URL}/contabilidade#t=${token}`,
    fields: { tokenHash: hashToken(token), tokenMonth: month, tokenExpiresAt: now + LINK_DAYS * 86_400_000 },
  };
}

/** O link confere com o guardado e ainda vale. */
export function tokenValid(state: ContabilState, token: string, now: number): boolean {
  if (!state.tokenHash || !state.tokenMonth || !(Number(state.tokenExpiresAt) > now)) return false;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const a = Buffer.from(hashToken(token));
  const b = Buffer.from(state.tokenHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Alíquota digitada ("1,2345") ou null se inválida. Volta no formato do painel. */
export function normalizeRate(v: unknown): string | null {
  const n = percent(v);
  return n === null ? null : String(n).replace('.', ',');
}

function contabilEmail(
  month: string,
  url: string,
  expiresAt: number,
  lembrete: boolean,
): { subject: string; text: string; html: string } {
  const mes = monthLabel(month);
  const ate = new Date(expiresAt).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE });
  const subject = `${lembrete ? 'Lembrete: ' : ''}alíquotas do IBS e da CBS de ${mes} (Mikma Lençóis)`;
  const intro = `Olá! Para as notas fiscais de ${mes} da Mikma Lençóis, precisamos das alíquotas efetivas do IBS e da CBS do Simples Nacional, as mesmas da apuração do DAS do mês.`;
  const passo = 'É só abrir o link e digitar as duas. Leva um minuto e não precisa de cadastro.';
  const fim = `O link vale até ${ate} e pode ser usado de novo para corrigir. Qualquer dúvida, é só responder este e-mail.`;
  const text = `${intro}\n\n${passo}\n\n${url}\n\n${fim}`;
  const html = emailLayout(
    `
    <div style="padding:32px 28px 8px;">
      ${emailParagraph(escapeHtml(intro))}
      ${emailParagraph(escapeHtml(passo))}
      ${emailCta('Informar as alíquotas', url)}
      ${emailParagraph(escapeHtml(fim), { muted: true })}
    </div>
    ${emailSignature()}`,
    { preheader: `Alíquotas do IBS e da CBS de ${mes}` },
  );
  return { subject, text, html };
}

/**
 * O que gravar antes de mandar: link novo, contagem e hora do envio, tudo
 * de uma vez. Gravar depois de mandar repetia o e-mail se a gravação
 * falhasse, e a contagem do mês anterior ficava valendo (sem lembretes).
 */
function claimFor(state: ContabilState, month: string, now: number, lembrete: boolean) {
  const link = newLink(month, now);
  const sends = lembrete && state.tokenMonth === month ? (state.sends ?? 0) + 1 : 1;
  return { link, sends, fields: { ...link.fields, sends, lastSentAt: now } };
}

/**
 * Manda o e-mail já registrado. Se o envio falhar, devolve a contagem, o
 * mês e a hora de antes, para o cron tentar de novo; o link do e-mail
 * anterior deixa de valer (o próximo leva um novo).
 */
async function deliver(
  state: ContabilState,
  month: string,
  claim: ReturnType<typeof claimFor>,
  lembrete: boolean,
): Promise<void> {
  const mail = contabilEmail(month, claim.link.url, claim.link.fields.tokenExpiresAt!, lembrete);
  try {
    await sendEmail({ to: state.email!, ...mail, from: 'contato' });
  } catch (err) {
    const prev = (v: unknown) => (v === undefined ? FieldValue.delete() : v);
    await contabilDoc()
      .set(
        { tokenMonth: prev(state.tokenMonth), sends: prev(state.sends), lastSentAt: prev(state.lastSentAt) },
        { merge: true },
      )
      .catch(e => console.error('[contabilidade] desfazer registro do envio', e));
    throw err;
  }
}

/** Manda o link (novo) para a contabilidade, registrando o envio antes. */
export async function sendContabilLink(
  state: ContabilState,
  month: string,
  now: number,
  lembrete: boolean,
): Promise<void> {
  if (!state.email) throw new Error('Sem e-mail da contabilidade');
  const claim = claimFor(state, month, now, lembrete);
  await contabilDoc().set(claim.fields, { merge: true });
  await deliver(state, month, claim, lembrete);
}

/** Aviso aos admins (e-mail) quando a contabilidade não respondeu até o dia 10. */
async function warnAdminsLate(month: string): Promise<void> {
  const to = await adminEmails();
  const mes = monthLabel(month);
  const text = `A contabilidade ainda não informou as alíquotas do IBS e da CBS de ${mes}. As notas continuam saindo com as do mês anterior. Vale falar com ela; o link foi reenviado hoje.`;
  await Promise.all(
    to.map(addr =>
      sendEmail({ to: addr, subject: `Alíquotas do IBS e da CBS de ${mes} ainda não vieram`, text }).catch(err =>
        console.error('[contabilidade] aviso admin', err),
      ),
    ),
  );
}

/**
 * Rodada diária (cron): manda o e-mail do mês ou o lembrete, se for o dia.
 * Decide e registra o envio numa transação: duas rodadas ao mesmo tempo
 * (cron repetido) não mandam o mesmo e-mail duas vezes.
 */
export async function runContabil(config: NfeConfig, now = Date.now()): Promise<string> {
  const { month } = brMonth(now);
  const claimed = await adminDb.runTransaction(async tx => {
    const state = ((await tx.get(contabilDoc())).data() as ContabilState | undefined) ?? {};
    const action = contabilAction(state, config, now);
    if (!action) return null;
    const claim = claimFor(state, month, now, action === 'lembrar');
    tx.set(contabilDoc(), claim.fields, { merge: true });
    return { state, action, claim };
  });
  if (!claimed) return 'nada';
  const { state, action, claim } = claimed;
  await deliver(state, month, claim, action === 'lembrar');
  // O último lembrete (3º e-mail do mês) também avisa os admins.
  if (action === 'lembrar' && claim.sends >= SEND_DAYS.length) await warnAdminsLate(month);
  return action;
}

/**
 * Grava as alíquotas que a contabilidade digitou: vão para as settings (de
 * onde a nota lê) e para o histórico. Avisa os admins do que mudou.
 */
export async function saveContabilRates(
  state: ContabilState,
  ibs: string,
  cbs: string,
  now: number,
  by: string,
): Promise<void> {
  const month = state.tokenMonth!;
  const store = adminDb.collection('settings').doc('store');
  const before = (await store.get()).data() ?? {};
  const history = [...(state.history ?? []), { month, ibs, cbs, at: now, by }].slice(-HISTORY_MAX);
  const batch = adminDb.batch();
  batch.set(store, { nfePIBSSN: ibs, nfePCBSSN: cbs }, { merge: true });
  batch.set(contabilDoc(), { filledMonth: month, filledAt: now, history }, { merge: true });
  await batch.commit();
  const mes = monthLabel(month);
  const was = (v: unknown) => (typeof v === 'string' && v.trim() ? v : 'vazia');
  const text = `A contabilidade informou as alíquotas de ${mes}:\n\nIBS: ${ibs}% (antes ${was(before.nfePIBSSN)})\nCBS: ${cbs}% (antes ${was(before.nfePCBSSN)})\n\nAs próximas notas já saem com elas.`;
  const to = await adminEmails().catch(() => []);
  await Promise.all(
    to.map(addr =>
      sendEmail({ to: addr, subject: `Alíquotas do IBS e da CBS de ${mes} atualizadas`, text }).catch(err =>
        console.error('[contabilidade] aviso admin', err),
      ),
    ),
  );
}

/** Resumo para o painel (sem o hash do link). */
export function contabilSummary(state: ContabilState) {
  return {
    email: state.email ?? '',
    tokenMonth: state.tokenMonth ?? null,
    lastSentAt: state.lastSentAt ?? null,
    filledMonth: state.filledMonth ?? null,
    filledAt: state.filledAt ?? null,
    history: (state.history ?? []).slice(-6).reverse(),
  };
}
