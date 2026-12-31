import { getMessaging, getToken, deleteToken, isSupported } from 'firebase/messaging';

import app from '@/lib/firebase/client';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';

/**
 * Marca deste navegador: alguém da equipe saiu da conta e o aviso foi
 * desligado. A permissão do navegador continua "concedida", então sem a
 * marca o painel não oferecia ativar de novo quando a pessoa voltasse.
 */
export const PUSH_OFF_KEY = 'mikma_push_off_logout';

type PushEnableResult =
  { ok: true } | { ok: false; reason: 'unsupported' | 'permission_denied' | 'no_token' | 'error'; detail?: unknown };

/**
 * Pede permissão de notificação e registra o token FCM do vendor no backend.
 * Idempotente: pode ser chamado toda vez que o painel carrega, sem duplicar
 * nada (o backend faz upsert por token).
 */
export async function enablePush(getIdToken: () => Promise<string>): Promise<PushEnableResult> {
  try {
    if (!(await isSupported())) return { ok: false, reason: 'unsupported' };
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return { ok: false, reason: 'unsupported' };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return { ok: false, reason: 'permission_denied' };

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');

    const messaging = getMessaging(app);

    // Força descartar qualquer subscription antiga em cache antes de pedir
    // uma nova, sem isso, o SDK pode reaproveitar uma subscription criada
    // com uma VAPID key antiga/incompatível, gerando um token que o
    // navegador acha válido mas o FCM já considera morto (NotRegistered).
    await deleteToken(messaging).catch(() => {});

    const token = await getToken(messaging, {
      vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token) return { ok: false, reason: 'no_token' };

    const idToken = await getIdToken();
    const res = await fetch('/api/painel/push-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ token }),
    });

    if (!res.ok) return { ok: false, reason: 'error', detail: await res.text().catch(() => '') };

    try {
      localStorage.removeItem(PUSH_OFF_KEY);
    } catch {
      /* sem storage */
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'error', detail: err };
  }
}

/** 'on': o servidor conhece este aparelho. 'off': desligado aqui. 'failed': deveria estar ligado e não está. */
export type PushHealth = 'on' | 'off' | 'failed';

let keeping: Promise<PushHealth> | null = null;

/**
 * Permissão dada não é aviso ligado: o cadastro pode ter falhado, ou vencido
 * e sido apagado. Confere no servidor e cadastra de novo (com um token novo)
 * se ele não conhecer o aparelho. Quem chama junto divide a mesma conferência.
 */
export function keepPush(getIdToken: () => Promise<string>): Promise<PushHealth> {
  keeping ??= checkPush(getIdToken).finally(() => {
    keeping = null;
  });
  return keeping;
}

async function checkPush(getIdToken: () => Promise<string>): Promise<PushHealth> {
  if (getPushPermissionState() !== 'granted' || pushOffAfterLogout()) return 'off';
  try {
    if (!(await isSupported())) return 'off';
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const token = await getToken(getMessaging(app), {
      vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    }).catch(() => null);
    if (token) {
      const res = await fetch('/api/painel/push-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getIdToken()}` },
        body: JSON.stringify({ token, check: true }),
      });
      if (!res.ok) return 'failed';
      if ((await res.json()).known) return 'on';
    }
    return (await enablePush(getIdToken)).ok ? 'on' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Verifica se o vendor já concedeu permissão de notificação neste navegador. */
export function getPushPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/** Saiu da conta e o aviso foi desligado aqui: dá para ativar de novo. */
export function pushOffAfterLogout(): boolean {
  return readLocal(PUSH_OFF_KEY) === '1';
}

/**
 * Saída da conta da equipe: este navegador para de receber o aviso de
 * pedido. Sem isso, quem ativava num computador da loja ou num celular
 * emprestado e saía deixava o aparelho recebendo cada pedido (itens e
 * valor) para quem pegasse depois. Apaga o token no servidor e no FCM
 * (o envio seguinte já o trata como morto, mesmo se o DELETE falhar).
 */
export async function disablePush(getIdToken: () => Promise<string>): Promise<void> {
  try {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration?.active?.scriptURL.endsWith('/firebase-messaging-sw.js')) return;
    if (!(await isSupported())) return;

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    }).catch(() => null);
    if (token) {
      const idToken = await getIdToken().catch(() => null);
      if (idToken) {
        await fetch('/api/painel/push-token', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ token }),
        }).catch(() => {});
      }
    }
    await deleteToken(messaging).catch(() => {});
    writeLocal(PUSH_OFF_KEY, '1');
  } catch {
    // best-effort: a saída da conta segue
  }
}
