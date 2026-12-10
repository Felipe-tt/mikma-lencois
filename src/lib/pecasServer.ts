import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { variantLabel } from '@/lib/variantLabel';
import { MOTIVO_SAIDA_LABEL, novoCodigo, type MotivoSaida, type Peca } from '@/lib/pecas';

/**
 * Operações das peças etiquetadas (ver lib/pecas.ts). Cada uma roda numa
 * transação junto com o `inventory`: a peça muda de status e o número do
 * estoque anda junto, com a linha no histórico.
 */

export class PecaErro extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

const pecas = () => adminDb.collection('pecas');
const inventory = (sku: string) => adminDb.collection('inventory').doc(sku);

/** Uma linha do histórico do estoque, no mesmo formato do painel. */
function log(type: 'in' | 'out', quantity: number, reason: string, by: string, date: string, saleId: string) {
  return { type, quantity, reason, date, by, saleId };
}

async function nomeProduto(productId: string): Promise<string> {
  const name = (await adminDb.collection('products').doc(productId).get()).data()?.name;
  return typeof name === 'string' && name.trim() ? name.trim() : 'Produto';
}

/**
 * Entrada de peças com etiqueta.
 * - `existente: false`: chegaram peças novas. Cria os códigos e soma no
 *   estoque.
 * - `existente: true`: etiqueta o que já está na loja. Não mexe no número,
 *   só limita a quantidade ao que ainda está sem etiqueta.
 */
export async function entradaPecas(
  sku: string, quantidade: number, existente: boolean, por: string,
): Promise<Peca[]> {
  const invRef = inventory(sku);
  const inv = await invRef.get();
  if (!inv.exists) throw new PecaErro('Variação não encontrada no estoque.', 404);
  const data = inv.data()!;
  const productId = String(data.productId ?? '');
  const produto = await nomeProduto(productId);
  const variacao = variantLabel(data.variant ?? {});
  const em = new Date().toISOString();
  const lote = novoCodigo();

  return adminDb.runTransaction(async tx => {
    const atual = await tx.get(invRef);
    if (!atual.exists) throw new PecaErro('Variação não encontrada no estoque.', 404);
    if (existente) {
      const naLoja = Math.max(0, Number(atual.data()!.quantity) || 0);
      const etiquetadas = (await tx.get(pecas().where('sku', '==', sku).where('status', '==', 'estoque').select())).size;
      const faltam = naLoja - etiquetadas;
      if (faltam <= 0) throw new PecaErro('Todas as peças desta variação no estoque já têm etiqueta.');
      if (quantidade > faltam) throw new PecaErro(`Só ${faltam} peça${faltam === 1 ? '' : 's'} desta variação ainda sem etiqueta.`);
    }
    const novas: Peca[] = Array.from({ length: quantidade }, () => ({
      codigo: novoCodigo(), sku, productId, produto, variacao, status: 'estoque',
      entrada: { em, por, lote, existente },
    }));
    // tx.create falha se o código já existir (chance desprezível): a
    // transação inteira volta e nada fica pela metade.
    for (const p of novas) tx.create(pecas().doc(p.codigo), p);
    if (!existente) {
      tx.update(invRef, {
        quantity: FieldValue.increment(quantidade),
        history: FieldValue.arrayUnion(log('in', quantidade, 'Entrada com etiqueta', por, em, `lote-${lote}`)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return novas;
  });
}

export async function buscarPeca(codigo: string): Promise<Peca | null> {
  const snap = await pecas().doc(codigo).get();
  return snap.exists ? (snap.data() as Peca) : null;
}

/** Peças na loja de uma variação, para reimprimir etiquetas. */
export async function pecasDaVariacao(sku: string, limite = 300): Promise<Peca[]> {
  const snap = await pecas().where('sku', '==', sku).where('status', '==', 'estoque').limit(limite).get();
  return snap.docs.map(d => d.data() as Peca).sort((a, b) => a.entrada.em.localeCompare(b.entrada.em));
}

async function lerPecas(tx: Transaction, codigos: string[]): Promise<Array<{ ref: DocumentReference; peca: Peca }>> {
  const refs = codigos.map(c => pecas().doc(c));
  const snaps = await tx.getAll(...refs);
  return snaps.map((s, i) => {
    if (!s.exists) throw new PecaErro(`Etiqueta ${codigos[i]} não é desta loja.`, 404);
    return { ref: refs[i], peca: s.data() as Peca };
  });
}

function porSku(lista: Array<{ peca: Peca }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const { peca } of lista) m.set(peca.sku, (m.get(peca.sku) ?? 0) + 1);
  return m;
}

/**
 * Saída de peças pelo leitor (venda no balcão, defeito, brinde). Todas ou
 * nenhuma: se uma já saiu, nada muda e a resposta diz qual.
 */
export async function saidaPecas(codigos: string[], motivo: MotivoSaida, por: string): Promise<{ saleId: string }> {
  const em = new Date().toISOString();
  const saleId = `pecas-${novoCodigo()}`;
  const reason = MOTIVO_SAIDA_LABEL[motivo];
  await adminDb.runTransaction(async tx => {
    const lista = await lerPecas(tx, codigos);
    const fora = lista.find(l => l.peca.status !== 'estoque');
    if (fora) throw new PecaErro(`A peça ${fora.peca.codigo} já saiu do estoque.`);
    const skus = porSku(lista);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    for (const { ref } of lista) tx.update(ref, { status: 'saida', saida: { motivo, em, por } });
    invSnaps.forEach((snap, i) => {
      if (!snap.exists) return;
      const n = skus.get(invRefs[i].id)!;
      // Nunca abaixo de zero: o número pode estar desencontrado do físico,
      // e a peça na mão é a prova de que ela existia.
      const quantidade = Math.max(0, (Number(snap.data()!.quantity) || 0) - n);
      tx.update(invRefs[i], {
        quantity: quantidade,
        history: FieldValue.arrayUnion(log('out', n, reason, por, em, saleId)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  });
  return { saleId };
}

/** Prazo para desfazer uma saída bipada por engano. */
export const DESFAZER_MS = 30 * 60_000;

/** Volta para o estoque peças que saíram por engano há pouco. */
export async function desfazerSaida(codigos: string[], por: string, agora = Date.now()): Promise<void> {
  const em = new Date(agora).toISOString();
  await adminDb.runTransaction(async tx => {
    const lista = await lerPecas(tx, codigos);
    for (const { peca } of lista) {
      if (peca.status !== 'saida' || !peca.saida || peca.saida.motivo === 'perdida') {
        throw new PecaErro(`A peça ${peca.codigo} não está numa saída que dê para desfazer.`);
      }
      if (agora - Date.parse(peca.saida.em) > DESFAZER_MS) {
        throw new PecaErro(`A saída da peça ${peca.codigo} foi há mais de 30 minutos. Use a entrada de estoque.`);
      }
    }
    const skus = porSku(lista);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    for (const { ref } of lista) tx.update(ref, { status: 'estoque', saida: FieldValue.delete() });
    invSnaps.forEach((snap, i) => {
      if (!snap.exists) return;
      const n = skus.get(invRefs[i].id)!;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(n),
        history: FieldValue.arrayUnion(log('in', n, 'Desfeito: saída bipada por engano', por, em, `desfeito-${novoCodigo()}`)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  });
}
