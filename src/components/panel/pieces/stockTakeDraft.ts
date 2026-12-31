import { sendInBatches } from '@/lib/inventory/pieceBatches';
import { callApi } from '@/lib/platform/callApi';

export interface Draft {
  escopo: string;
  codigos: string[];
  /** Quando foi bipado pela última vez. */
  em?: number;
}

/** O bipado fica no aparelho: recarregar a página no meio não perde a contagem. */
const DRAFT_KEY = 'inventario-pecas';

export function readDraft(): Draft {
  try {
    const r = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '') as Draft;
    if (Array.isArray(r.codigos) && typeof r.escopo === 'string') return r;
  } catch {
    /* sem rascunho */
  }
  return { escopo: '', codigos: [] };
}
export function saveDraft(r: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...r, em: Date.now() }));
  } catch {
    /* só conveniência */
  }
}

/** Lista de outro dia: a peça que sumiu depois dela passaria como contada. */
export function isOldDraft(r: Draft, now = Date.now()): boolean {
  return r.codigos.length > 0 && !(now - (r.em ?? 0) < 16 * 60 * 60 * 1000);
}

export function inBatches(url: string, codes: string[]) {
  return sendInBatches(codes, async chunk => {
    const { res, data } = await callApi<{ baixa: number }>(url, { method: 'POST', body: { codigos: chunk } });
    return { ok: res.ok, erro: data.error, baixa: data.baixa };
  });
}
