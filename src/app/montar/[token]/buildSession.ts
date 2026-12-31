import { doc, getDoc } from 'firebase/firestore';

import { VIEWER_TTL_MS } from '@/lib/cart/constants';
import { db } from '@/lib/firebase/db';
import type { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { withStoreDefaults } from '@/lib/settings/storeSettings';
import { foldText } from '@/lib/shared/text';
import { packageContents, parseTable, type PackageLine } from '@/lib/shipping/packageContents';
import type { Cart, Product, SharedCartEdit } from '@/types';

// Apoio do "montar junto" (page.tsx): nome salvo, id deste navegador, a
// entrada registrada no carrinho, envio das mudanças e leituras auxiliares.

export const NAME_KEY = 'mikma:montar-nome';

export function readStorage(key: string) {
  try {
    return typeof window === 'undefined' ? '' : (localStorage.getItem(key) ?? '');
  } catch {
    return '';
  }
}

/** 'off': o link não vale mais. 'failed': não deu agora (internet, servidor), e tentar de novo resolve. */
type JoinResult = 'ok' | 'off' | 'failed';

/**
 * Entra pelo link: abre uma sessão (anônima, se a pessoa não tem) e a
 * registra no carrinho. Só quem entrou pelo link atual lê o carrinho
 * (regras do Firestore): link trocado pelo dono corta quem tinha o antigo.
 */
async function joinShared(token: string, startGuest: () => Promise<boolean>): Promise<JoinResult> {
  if (!(await startGuest())) return 'failed';
  try {
    const { auth } = await import('@/lib/firebase/client');
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return 'failed';
    const res = await fetch(`/api/cart/shared/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ change: { op: 'join' } }),
    });
    if (res.ok) return 'ok';
    // 404, 409 e 410: link desligado ou vencido. O resto (servidor, limite) passa.
    return [404, 409, 410].includes(res.status) ? 'off' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Acha o dono do link e entra. `uid` só vale com result 'ok'. */
export async function openShared(
  token: string,
  startGuest: () => Promise<boolean>,
): Promise<{ uid: string; result: JoinResult }> {
  try {
    const uid = (await getDoc(doc(db, 'sharedCarts', token))).data()?.uid;
    if (!uid) return { uid: '', result: 'off' };
    return { uid, result: await joinShared(token, startGuest) };
  } catch {
    return { uid: '', result: 'failed' };
  }
}

/** Id aleatório deste navegador, pra aparecer uma vez só na lista de online. */
export function viewerId() {
  let id = readStorage('mikma:montar-id');
  if (!/^[A-Za-z0-9]{8,24}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('');
    try {
      localStorage.setItem('mikma:montar-id', id);
    } catch {
      /* sem storage */
    }
  }
  return id;
}

export function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sem storage */
  }
}

/** Manda uma mudança ao carrinho compartilhado: true quando salvou; senão a mensagem de erro. */
export async function postShared(token: string, name: string, change: object): Promise<true | string> {
  try {
    const res = await fetch(`/api/cart/shared/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ by: name.trim() || undefined, viewer: viewerId(), change }),
    });
    if (res.ok) return true;
    return (await res.json().catch(() => ({}))).error ?? 'Não deu para salvar. Tente de novo.';
  } catch {
    return 'Sem conexão. Tente de novo.';
  }
}

/** O aviso mostra a novidade mais recente: mudança no carrinho ou recado. */
export function latestNews(lastLog: SharedCartEdit | undefined, lastMsg: SharedCartEdit | undefined) {
  if (!lastMsg || (lastLog && lastMsg.at <= lastLog.at)) return lastLog;
  const text = lastMsg.text.length > 60 ? lastMsg.text.slice(0, 60) + '…' : lastMsg.text;
  return { ...lastMsg, text: `disse: “${text}”` };
}

/** Estoque dos SKUs (separados por vírgula). */
export function fetchStock(skus: string): Promise<Record<string, number>> {
  return fetch(`/api/stock?skus=${encodeURIComponent(skus)}`).then(r => (r.ok ? r.json() : {}));
}

// Tabela de medidas das Configurações (o que vem no pacote de cada tamanho).
// Com os padrões, como na página do produto (tabela nunca editada = a padrão).
export function sizeTableFrom(store: ReturnType<typeof useStoreSettings>): { lines: PackageLine[]; note: string } {
  if (store.status !== 'ready') return { lines: [], note: '' };
  const d = withStoreDefaults(store.data);
  const t = parseTable(d.sizeGuideColumns, d.sizeGuideRows);
  return { lines: packageContents(t.columns, t.rows), note: d.sizeGuideNote ?? '' };
}

export function filterCatalog(catalog: Product[], category: string, search: string): Product[] {
  return catalog.filter(
    p =>
      (!category || p.category === category) && (!search.trim() || foldText(p.name).includes(foldText(search.trim()))),
  );
}

/** Quem está com o link aberto agora (fora este navegador), o dono primeiro. */
export function onlineViewers(viewers: NonNullable<Cart['share']>['viewers'], now: number, me: string) {
  return Object.entries(viewers ?? {})
    .filter(([id, v]) => now - v.at < VIEWER_TTL_MS && id !== me)
    .map(([, v]) => v)
    .sort((a, b) => Number(!!b.owner) - Number(!!a.owner));
}

/** SKUs das fronhas avulsas (a primeira opção de cada), para o estoque da troca. */
export function pillowcaseSkus(pillowcases: Product[]): string {
  return pillowcases
    .flatMap(f => f.variants.slice(0, 1).map(v => `${f.id}_${v.id}`))
    .slice(0, 30)
    .join(',');
}
