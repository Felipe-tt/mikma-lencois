import 'server-only';

import { createHash } from 'node:crypto';

import type { DecodedIdToken, UserRecord } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

import { deviceLabel } from '@/lib/auth/passkeys';
import { newDeviceEmail } from '@/lib/email/newDeviceEmail';
import { DAY_MS, RETENTION } from '@/lib/platform/retention';

/**
 * Aviso de acesso por aparelho novo, para clientes (a equipe tem o dela, em
 * lib/staff/staffDevices.ts). A confirmação por e-mail do login só pega senha que
 * já vazou ou acesso fora do normal: uma senha roubada de outro jeito
 * entrava em silêncio. Agora, quando a conta é aberta num aparelho que ela
 * não usava, a dona recebe um e-mail com quando, onde e como foi, e o que
 * fazer se não foi ela.
 *
 * Roda na troca do login confiável (/api/auth/trust), por onde passa todo
 * login com senha ou Google que abre os dados da conta: quem entra direto no
 * Firebase para fugir do aviso fica sem endereço, pedidos e CPF.
 *
 * O aparelho é o cookie da equipe (id aleatório, HttpOnly, 1 ano). No banco
 * ficam só o hash dele, o tipo do aparelho e as datas (userDevices/{uid}),
 * e os países de onde a conta entrou (até 10), para unusualLoginPlace.
 */
const COLLECTION = 'userDevices';
const MAX_DEVICES = 20;
/** Aparelho sem uso por 13 meses sai da lista (o cookie dura 1 ano). */
const DEVICE_FORGET_MS = RETENTION.knownDeviceDays * DAY_MS;
/** Primeiro aparelho de conta criada há menos de 1 dia: é o do cadastro. */
const SIGNUP_GRACE_MS = 24 * 3600_000;
/**
 * Só login recente é acesso novo. Uma sessão antiga vista aqui pela primeira
 * vez (de antes deste aviso existir) só entra na lista. O login com senha
 * só vira confiável nesse prazo (TICKET_TTL_MS), então ninguém foge do aviso
 * esperando.
 */
const FRESH_LOGIN_MS = 15 * 60_000;

const hashId = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 32);
const MAX_COUNTRIES = 10;
/** Rede Tor: nunca vira lugar de costume. */
const TOR = 'T1';

/** Cookie que o navegador manda: base64url, do tamanho que o servidor gera. */
export const isDeviceId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(v);

/** Login de cliente com senha ou Google. Passkey e convidado não; a equipe tem o aviso dela. */
export function customerLoginVia(decoded: DecodedIdToken): 'password' | 'google' | null {
  const role = (decoded as { role?: unknown }).role;
  if (role === 'seller' || role === 'admin') return null;
  const provider = (decoded.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  if (provider === 'password') return 'password';
  return provider === 'google.com' ? 'google' : null;
}

interface Device {
  id: string;
  label: string;
  firstSeen: string;
  lastSeen?: string;
}

/**
 * Guarda o aparelho na lista da conta. 'first': a lista estava vazia (o
 * cadastro, ou o primeiro login depois deste aviso existir). `alertFor` é o
 * auth_time do login que pode gerar aviso; volta `alert: true` só uma vez
 * por login, mesmo com várias abas pedindo ao mesmo tempo.
 */
async function rememberDevice(
  db: Firestore,
  uid: string,
  deviceId: string,
  label: string,
  country: string | null,
  now: number,
  alertFor: number | null,
) {
  const ref = db.collection(COLLECTION).doc(uid);
  const hash = hashId(deviceId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const iso = new Date(now).toISOString();
    const all: Device[] = snap.exists ? ((snap.get('devices') as Device[] | undefined) ?? []) : [];
    const recent = all.filter(d => now - Date.parse(d.lastSeen ?? d.firstSeen) < DEVICE_FORGET_MS);
    const known = recent.some(d => d.id === hash);
    const devices = known
      ? recent.map(d => (d.id === hash ? { ...d, lastSeen: iso } : d))
      : [...recent, { id: hash, label, firstSeen: iso, lastSeen: iso }].slice(-MAX_DEVICES);
    let seen: 'known' | 'new' | 'first' = all.length === 0 ? 'first' : 'new';
    if (known) seen = 'known';
    const alert = seen !== 'known' && alertFor !== null && snap.get('alertedLogin') !== alertFor;
    // Países de onde a conta entrou com login que valeu, o mais recente por último.
    const before = (snap.get('countries') as string[] | undefined) ?? [];
    const countries =
      country && country !== TOR ? [...before.filter(c => c !== country), country].slice(-MAX_COUNTRIES) : before;
    tx.set(ref, { devices, countries, updatedAt: iso, ...(alert ? { alertedLogin: alertFor } : {}) }, { merge: true });
    return { seen, alert };
  });
}

interface LoginAccess {
  deviceId: string;
  userAgent: string | null;
  ip: string;
  place: string | null;
  /** País (requestCountry): entra na lista de países da conta. */
  country: string | null;
}

export interface DeviceAlertDeps {
  /** adminAuth.getUser: data de criação da conta (só no primeiro aparelho). */
  getUser: (uid: string) => Promise<Pick<UserRecord, 'metadata'>>;
  /** Limite de avisos por conta (rateLimit). */
  allowAlert: (uid: string) => Promise<boolean>;
  send: (mail: { to: string; subject: string; text: string; html: string }) => Promise<unknown>;
  /** Base dos links do e-mail. */
  appUrl: string;
  /**
   * Este login (o mesmo ticket) acabou de ser aprovado pela dona no e-mail
   * de confirmação de login: o aviso só repetiria o que ela aprovou. Vale
   * só para esse login, e não para a conta toda: outro login logo depois
   * ainda avisa.
   */
  confirmedByEmail?: () => Promise<boolean>;
}

type DeviceOutcome = 'skipped' | 'known' | 'remembered' | 'limited' | 'alerted';

/** Registra o aparelho deste login de cliente e avisa a dona da conta se for novo. */
export async function noteCustomerLogin(
  db: Firestore,
  decoded: DecodedIdToken,
  access: LoginAccess,
  deps: DeviceAlertDeps,
  now = Date.now(),
): Promise<DeviceOutcome> {
  const via = customerLoginVia(decoded);
  if (!via || !decoded.email || !isDeviceId(access.deviceId)) return 'skipped';
  const fresh = now - decoded.auth_time * 1000 <= FRESH_LOGIN_MS;
  const label = deviceLabel(access.userAgent);
  const { seen, alert } = await rememberDevice(
    db,
    decoded.uid,
    access.deviceId,
    label,
    access.country,
    now,
    fresh ? decoded.auth_time : null,
  );
  if (seen === 'known') return 'known';
  if (!alert) return 'remembered';
  if (seen === 'first') {
    // Conta recém-criada: este é o aparelho do cadastro. Sem a data, avisa.
    const created = Date.parse((await deps.getUser(decoded.uid).catch(() => null))?.metadata.creationTime ?? '');
    if (now - created < SIGNUP_GRACE_MS) return 'remembered';
  }
  if (await deps.confirmedByEmail?.().catch(() => false)) return 'remembered';
  if (!(await deps.allowAlert(decoded.uid))) return 'limited';

  await db
    .collection(COLLECTION)
    .doc(decoded.uid)
    .set({ lastAlertAt: new Date(now).toISOString() }, { merge: true });
  const mail = newDeviceEmail({
    email: decoded.email,
    when: new Date(now),
    device: label,
    place: access.place,
    ip: access.ip,
    via,
    actionUrl: via === 'google' ? `${deps.appUrl}/conta` : `${deps.appUrl}/entrar?esqueci=1`,
  });
  await deps.send({ to: decoded.email, ...mail });
  return 'alerted';
}

/**
 * Login com senha num aparelho que a conta não usa, vindo de um país de onde
 * ela nunca entrou (ou pela rede Tor): a checagem do site pede a confirmação
 * por e-mail (/api/auth/login), em vez de só avisar depois. Quem pegou a
 * senha de alguém daqui e tenta de fora não entra. Sem países guardados
 * (conta nova, ou de antes disto) só a rede Tor pede.
 */
export async function unusualLoginPlace(
  db: Firestore,
  uid: string,
  deviceId: string | undefined,
  country: string | null,
  now = Date.now(),
): Promise<boolean> {
  if (!country) return false;
  const snap = await db.collection(COLLECTION).doc(uid).get();
  const devices: Device[] = snap.exists ? ((snap.get('devices') as Device[] | undefined) ?? []) : [];
  const hash = isDeviceId(deviceId) ? hashId(deviceId) : null;
  if (hash && devices.some(d => d.id === hash && now - Date.parse(d.lastSeen ?? d.firstSeen) < DEVICE_FORGET_MS)) {
    return false;
  }
  if (country === TOR) return true;
  const countries: string[] = snap.exists ? ((snap.get('countries') as string[] | undefined) ?? []) : [];
  return countries.length > 0 && !countries.includes(country);
}

/** Conta apagada: a lista de aparelhos sai junto. */
export async function forgetUserDevices(db: Firestore, uid: string): Promise<void> {
  await db.collection(COLLECTION).doc(uid).delete();
}
