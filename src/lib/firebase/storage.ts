import { connectStorageEmulator, getStorage } from 'firebase/storage';

import { ensureAppCheck } from './appCheck';
import app from './client';

// Separado do client.ts: só o cadastro de produto (painel) sobe fotos.
// No client.ts o SDK de Storage ia no bundle de todo visitante da loja.
ensureAppCheck();
export const storage = getStorage(app);
// O padrão insiste por 10 minutos, com o cadastro preso em "Enviando fotos".
storage.maxUploadRetryTime = 3 * 60_000;

// Testes ponta a ponta: Storage do emulador (NEXT_PUBLIC_FIREBASE_EMULATORS=1, nunca em produção).
if (process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' && typeof window !== 'undefined') {
  try {
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  } catch {
    /* já conectado */
  }
}
