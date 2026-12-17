import { createHash } from 'node:crypto';

/**
 * Um token de push por aparelho da equipe, não por pessoa. O aparelho é o
 * cookie mikma_dev (id aleatório, HttpOnly); no banco fica só o hash. Antes
 * era um token por pessoa: quem ativava no computador apagava o token do
 * celular, que parava de receber o aviso de pedido sem nenhum sinal (a
 * permissão continuava concedida, então o painel nem oferecia de novo).
 */
export const pushDeviceKey = (deviceId: string) =>
  createHash('sha256').update(`push:${deviceId}`).digest('hex').slice(0, 32);

export interface StoredPushToken {
  id: string;
  uid?: string;
  device?: string;
  updatedAtMs: number;
}

/** Tokens com o mesmo dono e aparelho (token sem aparelho conta como um só). */
const slot = (t: StoredPushToken) => `${t.uid ?? `id:${t.id}`}|${t.device ?? ''}`;

/**
 * Ao cadastrar um token: os antigos do mesmo aparelho saem (o navegador
 * troca de token e o velho segue válido por um tempo, gerando push em
 * dobro). Tokens antigos sem aparelho também saem, como antes. Sem cookie
 * de aparelho, vale a regra antiga: um token por pessoa.
 */
export function tokensToReplace(mine: StoredPushToken[], token: string, device: string | null): string[] {
  return mine
    .filter(t => t.id !== token && (device === null || !t.device || t.device === device))
    .map(t => t.id);
}

/** No envio: o mais recente de cada aparelho; os outros são zumbis. */
export function pickLatestPerDevice(all: StoredPushToken[]): { keep: string[]; stale: string[] } {
  const latest = new Map<string, StoredPushToken>();
  for (const t of all) {
    const cur = latest.get(slot(t));
    if (!cur || t.updatedAtMs > cur.updatedAtMs) latest.set(slot(t), t);
  }
  const keep = [...latest.values()].map(t => t.id);
  const kept = new Set(keep);
  return { keep, stale: all.filter(t => !kept.has(t.id)).map(t => t.id) };
}
