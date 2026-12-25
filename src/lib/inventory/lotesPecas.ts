import { codigoLegivel } from '@/lib/inventory/pecas';
import { plural } from '@/lib/shared/plural';

/** Até 200 por chamada: o limite da rota (uma transação por lote). */
const LOTE_PECAS = 200;

interface ResultadoLotes {
  /** Códigos que o servidor aceitou. */
  feitos: string[];
  /** Códigos de lotes que falharam (nada deles mudou: cada lote é uma transação). */
  falharam: string[];
  /** Mensagens de erro, sem repetir. */
  erros: string[];
  baixa: number;
}

type Enviar = (codigos: string[]) => Promise<{ ok: boolean; erro?: string; baixa?: number }>;

/**
 * Manda os códigos em lotes e segue mesmo se um lote falhar. Antes parava
 * no primeiro erro e a tela não dizia que os lotes anteriores já tinham
 * passado nem quais peças ficaram de fora.
 */
export async function enviarEmLotes(codigos: string[], enviar: Enviar, lote = LOTE_PECAS): Promise<ResultadoLotes> {
  const r: ResultadoLotes = { feitos: [], falharam: [], erros: [], baixa: 0 };
  for (let i = 0; i < codigos.length; i += lote) {
    const parte = codigos.slice(i, i + lote);
    let erro: string | undefined;
    try {
      const res = await enviar(parte);
      if (res.ok) {
        r.feitos.push(...parte);
        r.baixa += res.baixa ?? 0;
        continue;
      }
      erro = res.erro;
    } catch {
      erro = 'Sem conexão.';
    }
    r.falharam.push(...parte);
    const msg = erro ?? 'Erro no servidor.';
    if (!r.erros.includes(msg)) r.erros.push(msg);
  }
  return r;
}

/** "3 peças não foram: ABCD-1234, ... Motivo." para o aviso da tela. */
export function avisoFalhas(r: ResultadoLotes, max = 8): string {
  const lista = r.falharam.slice(0, max).map(codigoLegivel).join(', ');
  const resto = r.falharam.length > max ? ` e mais ${r.falharam.length - max}` : '';
  return `${plural(r.falharam.length, 'peça não foi', 'peças não foram')}: ${lista}${resto}. ${r.erros.join(' ')} Elas continuam na lista para tentar de novo.`;
}
