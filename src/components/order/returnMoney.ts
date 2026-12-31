import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

/** Dinheiro da devolução como a troca guarda (o cliente lê, só o servidor grava). */
export interface ReturnMoney {
  type: 'troca' | 'devolucao';
  status: string;
  estorno?: { status?: 'processando' | 'feito' | 'falhou'; cents?: number; at?: string; via?: string };
}

const HOW = 'o pedido inteiro pelo mesmo meio do pagamento, e só parte dele por PIX na chave CPF de quem comprou';

/**
 * Quando e como o dinheiro volta, numa frase. Antes a página dizia só "o
 * valor volta pelo mesmo meio de pagamento", sem quando nem se já voltou.
 * null: troca sem dinheiro a devolver.
 */
export function returnMoneyText(t: ReturnMoney, { card, arrived }: { card: boolean; arrived: boolean }): string | null {
  const e = t.estorno;
  if (e?.status === 'feito' && e.cents) {
    const day = e.at
      ? ` em ${new Date(e.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE })}`
      : '';
    // Pedido no cartão devolvido por PIX não aparece na fatura.
    let where = card ? ' No cartão, o valor pode aparecer só na fatura seguinte.' : '';
    if (e.via === 'pix') where = ' Foi por PIX, para a chave CPF de quem comprou.';
    else if (e.via === 'fora') where = ' A loja devolveu o valor direto para você.';
    return `Devolvemos ${formatCurrency(e.cents)}${day}.${where}`;
  }
  if (e?.status === 'processando' && e.cents) return `Estamos devolvendo ${formatCurrency(e.cents)}.`;
  if (t.type !== 'devolucao' || t.status === 'recusada') return null;
  if (t.status === 'concluida') return `As peças foram conferidas e o dinheiro está a caminho: ${HOW}.`;
  return arrived
    ? `Conferidas as peças, devolvemos o dinheiro na hora: ${HOW}.`
    : `Quando as peças chegarem e forem conferidas, devolvemos o dinheiro na hora: ${HOW}.`;
}
