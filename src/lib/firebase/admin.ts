import 'server-only';

import type { App } from 'firebase-admin/app';
import { initializeApp, getApps, cert, applicationDefault } from 'firebase-admin/app';
import type { AppCheck } from 'firebase-admin/app-check';
import { getAppCheck } from 'firebase-admin/app-check';
import type { Auth } from 'firebase-admin/auth';
import { getAuth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirestore } from 'firebase-admin/firestore';
import type { Messaging } from 'firebase-admin/messaging';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';

import { envPrivateKey } from './signer';

// Evita MaxListenersExceededWarning do Firebase Admin em SSR
if (typeof process !== 'undefined' && process.setMaxListeners) {
  process.setMaxListeners(25);
}

function getAdminApp(): App {
  // Só o app padrão: o primeiro da lista podia ser o da sincronia do cache
  // (platform/cacheTagSync.mjs), sem o bucket, e aí toda foto dava erro até o
  // servidor reiniciar.
  const ours = getApps().find(a => a.name === '[DEFAULT]');
  if (ours) return ours;

  // Em produção não há chave fixa: o Cloud Run do App Hosting entrega a
  // credencial da própria conta do servidor (applicationDefault). Os custom
  // tokens das passkeys são assinados pela API IAM Credentials. Com
  // FIREBASE_PRIVATE_KEY no ambiente (uso local e e2e), usa a chave.
  const privateKey = envPrivateKey();
  return initializeApp({
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    credential: privateKey
      ? cert({ projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey })
      : applicationDefault(),
    // Sem isso, adminStorage.bucket() (sign-upload, delete de imagem, etc.)
    // não sabe em qual bucket operar e lança "Bucket name not specified or
    // invalid", é o que causava o 500 no upload de imagem do rascunho.
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  });
}

// Lazy getters, só inicializa quando chamado em runtime, não no build
let _db: Firestore | null = null;
let _auth: Auth | null = null;
let _messaging: Messaging | null = null;

function getAdminDb(): Firestore {
  if (!_db) _db = getFirestore(getAdminApp());
  return _db;
}

function getAdminAuth(): Auth {
  if (!_auth) _auth = getAuth(getAdminApp());
  return _auth;
}

// getMessaging() sem argumento depende do app default já estar
// inicializado antes de ser chamado, como a inicialização aqui é lazy,
// passar getAdminApp() explicitamente evita o erro
// "The default Firebase app does not exist" quando esta é a primeira
// coisa a tocar o firebase-admin numa invocação (ex: rota que só usa
// notifySeller e nunca toca adminDb/adminAuth antes).
export function getAdminMessaging(): Messaging {
  if (!_messaging) {
    _messaging = getMessaging(getAdminApp());
  }
  return _messaging;
}

// App Check: emite o token do provedor próprio (src/app/api/app-check/route.ts).
export function getAdminAppCheck(): AppCheck {
  return getAppCheck(getAdminApp());
}

export const adminStorage = {
  bucket: () => getAdminStorage(getAdminApp()).bucket(),
};

// Aliases para compatibilidade com código existente
export const adminDb = new Proxy({} as Firestore, {
  get(_, prop) {
    return Reflect.get(getAdminDb(), prop);
  },
});

export const adminAuth = new Proxy({} as Auth, {
  get(_, prop) {
    return Reflect.get(getAdminAuth(), prop);
  },
});
