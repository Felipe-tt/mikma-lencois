import { readableCode } from '@/lib/inventory/pieceCodes';
import { plural } from '@/lib/shared/plural';

/** Até 200 por chamada: o limite da rota (uma transação por lote). */
const PIECES_BATCH = 200;

interface BatchResult {
  /** Códigos que o servidor aceitou. */
  feitos: string[];
  /** Códigos de lotes que falharam (nada deles mudou: cada lote é uma transação). */
  falharam: string[];
  /** Mensagens de erro, sem repetir. */
  erros: string[];
  baixa: number;
}

type SendFn = (codes: string[]) => Promise<{ ok: boolean; erro?: string; baixa?: number }>;

/**
 * Manda os códigos em lotes e segue mesmo se um lote falhar. Antes parava
 * no primeiro erro e a tela não dizia que os lotes anteriores já tinham
 * passado nem quais peças ficaram de fora.
 */
export async function sendInBatches(codes: string[], send: SendFn, batchSize = PIECES_BATCH): Promise<BatchResult> {
  const r: BatchResult = { feitos: [], falharam: [], erros: [], baixa: 0 };
  for (let i = 0; i < codes.length; i += batchSize) {
    const chunk = codes.slice(i, i + batchSize);
    let error: string | undefined;
    try {
      const res = await send(chunk);
      if (res.ok) {
        r.feitos.push(...chunk);
        r.baixa += res.baixa ?? 0;
        continue;
      }
      error = res.erro;
    } catch {
      error = 'Sem conexão.';
    }
    r.falharam.push(...chunk);
    const msg = error ?? 'Erro no servidor.';
    if (!r.erros.includes(msg)) r.erros.push(msg);
  }
  return r;
}

/** "3 peças não foram: ABCD-1234, ... Motivo." para o aviso da tela. */
export function failureNotice(r: BatchResult, max = 8): string {
  const list = r.falharam.slice(0, max).map(readableCode).join(', ');
  const moreText = r.falharam.length > max ? ` e mais ${r.falharam.length - max}` : '';
  return `${plural(r.falharam.length, 'peça não foi', 'peças não foram')}: ${list}${moreText}. ${r.erros.join(' ')} Elas continuam na lista para tentar de novo.`;
}
