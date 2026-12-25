import { useSyncExternalStore } from 'react';

import { loadFirestore } from '@/lib/firebase/lazyDb';
import type { StoreSettings } from '@/lib/settings/storeSettings';

/**
 * Configurações da loja (settings/store) no navegador, lidas uma vez por
 * página aberta e atualizadas sozinhas quando alguém salva. Antes cada tela
 * do painel (e o ProductForm duas vezes) fazia o próprio getDoc.
 *
 * Devolve o documento como está salvo: quem precisa dos padrões usa
 * withStoreDefaults (assim os textos padrão não vão para toda tela).
 */
export type StoreSettingsDoc = Partial<StoreSettings>;

export interface StoreSettingsState {
  status: 'loading' | 'ready' | 'failed';
  /** O que está salvo; undefined se o documento não existe ou não chegou. */
  data?: StoreSettingsDoc;
}

const INITIAL: StoreSettingsState = { status: 'loading' };

let state = INITIAL;
// Última versão vinda do servidor (não do cache do aparelho).
let confirmed: { data: StoreSettingsDoc | undefined } | null = null;
let listening = false;
// Conteúdo da última versão, para ignorar avisos que só mudam a origem.
let lastJson = '';
const listeners = new Set<() => void>();
const waiting = new Set<{ resolve: (data: StoreSettingsDoc | undefined) => void; reject: (e: unknown) => void }>();

function emit(next: StoreSettingsState) {
  state = next;
  listeners.forEach(l => l());
}

function fail(error: unknown) {
  // A próxima tela que pedir tenta de novo.
  listening = false;
  confirmed = null;
  waiting.forEach(w => w.reject(error));
  waiting.clear();
  if (state.status !== 'ready') emit({ status: 'failed' });
}

// Um onSnapshot só, que fica aberto enquanto a página estiver aberta: trocar
// de tela no painel não lê o documento de novo.
function listen() {
  if (listening) return;
  listening = true;
  loadFirestore()
    .then(({ db, doc, onSnapshot }) =>
      onSnapshot(
        doc(db, 'settings', 'store'),
        // Sem isto, o servidor confirmando o que já estava no cache do
        // aparelho não avisa nada, e quem espera a versão do servidor
        // ficaria esperando para sempre.
        { includeMetadataChanges: true },
        snap => {
          // Cache do aparelho sem o documento: ainda não leu de verdade.
          if (snap.metadata.fromCache && !snap.exists()) return;
          const json = JSON.stringify(snap.data() ?? null);
          // Mesmo conteúdo: mantém o mesmo objeto e não redesenha ninguém.
          const changed = state.status !== 'ready' || json !== lastJson;
          const data = changed ? (snap.data() as StoreSettingsDoc | undefined) : state.data;
          lastJson = json;
          if (!snap.metadata.fromCache) {
            confirmed = { data };
            waiting.forEach(w => w.resolve(data));
            waiting.clear();
          }
          if (changed) emit({ status: 'ready', data });
        },
        fail,
      ),
    )
    .catch(fail);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  listen();
  return () => {
    listeners.delete(listener);
  };
}

/** Configurações atuais da loja, acompanhando mudanças. */
export function useStoreSettings(): StoreSettingsState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}

/**
 * Configurações confirmadas pelo servidor, para um formulário que edita e
 * grava só o que mudou (o cache do aparelho pode estar atrasado).
 */
export function loadStoreSettings(): Promise<StoreSettingsDoc | undefined> {
  if (confirmed) return Promise.resolve(confirmed.data);
  return new Promise((resolve, reject) => {
    waiting.add({ resolve, reject });
    listen();
  });
}
