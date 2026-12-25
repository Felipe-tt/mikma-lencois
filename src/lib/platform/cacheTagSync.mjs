// Cache handler do 'use cache' (next.config.mjs, cacheHandlers.default):
// o mesmo cache em memória do Next, mais a troca das tags limpas entre as
// instâncias do Cloud Run (até 2, ver apphosting.yaml).
//
// Sem isso, o revalidateTag de uma edição no painel (preço, produto
// ativo, estoque, configurações) só valia na instância que recebeu o
// pedido: a outra seguia mostrando o valor antigo até o fim do cache
// (1 h na home, 10 min no catálogo, 5 min na página do produto).
//
// Como funciona: quem limpa uma tag grava a hora dela no documento
// cacheTags/site. Antes de ler o cache, cada instância relê esse documento
// no máximo a cada SYNC_INTERVAL_MS e limpa na memória as tags que outra
// instância limpou. A tabela de tags do Next é a mesma das páginas
// pré-renderizadas, então a página inteira também é refeita.
// Custo: uma leitura a cada 20 s por instância com visita (bem dentro da
// cota grátis do Firestore) e uma escrita por edição. Falha no banco nunca
// derruba a página: só volta ao comportamento antigo (fim do cache).
//
// Arquivo .mjs puro: o Next importa este caminho direto no servidor, sem
// passar pelo bundler (nada de alias "@/" nem TypeScript aqui).

import { createDefaultCacheHandler } from 'next/dist/server/lib/cache-handlers/default.js';

export const SYNC_INTERVAL_MS = 20_000;
/** Quanto a leitura pode segurar a página antes de seguir sem ela. */
export const SYNC_WAIT_MS = 1_000;
/** Na primeira leitura, só importam as tags limpas nos últimos 2 dias. */
export const FIRST_SYNC_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * @typedef {{ read(): Promise<Record<string, number>>, write(tags: Record<string, number>): Promise<void> }} TagStore
 * @typedef {import('next/dist/server/lib/cache-handlers/types').CacheHandler} CacheHandler
 */

/**
 * @param {{ inner: CacheHandler, store: () => Promise<TagStore | null>, now?: () => number,
 *   intervalMs?: number, waitMs?: number, log?: (msg: string, err?: unknown) => void }} opts
 * @returns {CacheHandler}
 */
export function createSyncedCacheHandler({
  inner,
  store,
  now = Date.now,
  intervalMs = SYNC_INTERVAL_MS,
  waitMs = SYNC_WAIT_MS,
  log = (msg, err) => console.error(`[cacheTagSync] ${msg}`, err ?? ''),
}) {
  /** Hora de cada tag já aplicada aqui (limpa por nós ou vista no banco). */
  const seen = new Map();
  let firstSync = true;
  let lastSyncAt = -Infinity;
  /** @type {Promise<void> | null} */
  let inflight = null;
  let warned = false;

  const warnOnce = (/** @type {string} */ msg, /** @type {unknown} */ err) => {
    if (warned) return;
    warned = true;
    log(msg, err);
  };

  async function sync() {
    const s = await store();
    if (!s) return;
    const remote = await s.read();
    const t = now();
    const expire = [];
    for (const [tag, at] of Object.entries(remote)) {
      if (typeof at !== 'number') continue;
      const known = seen.get(tag);
      // Tag nunca vista: na primeira leitura só as recentes; depois, todas.
      const isNew = !firstSync || at > t - FIRST_SYNC_WINDOW_MS;
      if (known === undefined ? isNew : at > known) {
        expire.push(tag);
      }
      seen.set(tag, Math.max(at, known ?? 0));
    }
    firstSync = false;
    if (expire.length) await inner.updateTags(expire, { expire: 0 });
  }

  return {
    get: (key, softTags) => inner.get(key, softTags),
    set: (key, entry) => inner.set(key, entry),
    getExpiration: tags => inner.getExpiration(tags),

    async refreshTags() {
      await inner.refreshTags();
      if (now() - lastSyncAt < intervalMs) return;
      lastSyncAt = now();
      inflight ??= sync()
        .catch(err => warnOnce('falha ao ler as tags das outras instâncias', err))
        .finally(() => {
          inflight = null;
        });
      // Banco lento: a página segue com o cache local e a leitura termina
      // sozinha, valendo para os próximos pedidos.
      let timer;
      await Promise.race([
        inflight,
        new Promise(r => {
          timer = setTimeout(r, waitMs);
        }),
      ]);
      clearTimeout(timer);
    },

    async updateTags(tags, durations) {
      await inner.updateTags(tags, durations);
      if (!tags.length) return;
      try {
        const s = await store();
        if (!s) return;
        const at = now();
        /** @type {Record<string, number>} */
        const update = {};
        for (const tag of tags) {
          update[tag] = at;
          seen.set(tag, at);
        }
        await s.write(update);
      } catch (err) {
        warnOnce('falha ao avisar as outras instâncias', err);
      }
    },
  };
}

/** @type {Promise<TagStore | null> | null} */
let firestoreStore = null;

/** Documento cacheTags/site no Firestore (Admin SDK, app próprio). */
function getFirestoreStore() {
  // Build (pré-renderização) e testes não falam com o banco.
  if (process.env.NEXT_PHASE === 'phase-production-build' || process.env.VITEST) return Promise.resolve(null);
  firestoreStore ??= (async () => {
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    if (!projectId) return null;
    const { initializeApp, getApps, cert, applicationDefault } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    // App com nome próprio: não disputa o app padrão do lib/firebase/admin.ts.
    const NAME = 'cache-tags';
    let app = getApps().find(a => a.name === NAME);
    if (!app) {
      const raw = process.env.FIREBASE_PRIVATE_KEY?.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
      const privateKey = raw?.replace(/\\n/g, '\n').trim();
      app = initializeApp(
        {
          projectId,
          credential: privateKey
            ? cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey })
            : applicationDefault(),
        },
        NAME,
      );
    }
    const ref = getFirestore(app).collection('cacheTags').doc('site');
    return {
      async read() {
        const tags = (await ref.get()).get('tags');
        return tags && typeof tags === 'object' ? tags : {};
      },
      async write(tags) {
        await ref.set({ tags }, { merge: true });
      },
    };
  })().catch(err => {
    firestoreStore = null;
    throw err;
  });
  return firestoreStore;
}

// Mesmo tamanho do cache padrão do Next (cacheMaxMemorySize, 50 MB).
export default createSyncedCacheHandler({
  inner: createDefaultCacheHandler(50 * 1024 * 1024),
  store: getFirestoreStore,
});
