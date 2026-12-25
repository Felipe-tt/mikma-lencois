import 'server-only';

import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';

import { variantLabel } from '@/lib/catalog/variantLabel';
import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { baixaDasPerdidas, MOTIVO_SAIDA_LABEL, novoCodigo, type MotivoSaida, type Peca } from '@/lib/inventory/pecas';
import { revalidarEstoque } from '@/lib/inventory/revalidarEstoque';
import { plural } from '@/lib/shared/plural';

/**
 * Operações das peças etiquetadas (ver lib/inventory/pecas.ts). Cada uma roda numa
 * transação junto com o `inventory`: a peça muda de status e o número do
 * estoque anda junto, com a linha no histórico.
 */

export class PecaErro extends Error {
  /** `code`: a tela pode perguntar e repetir (ver saidaPecas). */
  constructor(
    message: string,
    readonly status = 409,
    readonly code?: string,
  ) {
    super(message);
  }
}

const pecas = () => adminDb.collection('pecas');
/** Pedido pago ainda na loja: dá para conferir as peças do pacote. */
const EMBALANDO = new Set(['paid', 'preparing']);
/** Valores por consulta 'in' do Firestore. */
const IN_MAX = 30;
const inventory = (sku: string) => adminDb.collection('inventory').doc(sku);
/** Campos do estoque que o inventário usa (sem o histórico, que é grande). */
const INV_CAMPOS = ['productId', 'quantity', 'variant'];

/** Uma linha do histórico do estoque, no mesmo formato do painel. */
function log(type: 'in' | 'out', quantity: number, reason: string, by: string, date: string, saleId: string) {
  return { type, quantity, reason, date, by, saleId };
}

interface InfoProduto {
  nome: string;
  cores: Map<string, string>;
}

/** Nome do produto e o nome de cada cor como foi cadastrado (o estoque só guarda o código da cor). */
async function infoProduto(productId: string): Promise<InfoProduto> {
  const data = productId ? (await adminDb.collection('products').doc(productId).get()).data() : undefined;
  const nome = typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : 'Produto';
  const cores = new Map<string, string>();
  for (const v of (data?.variants ?? []) as Array<{ id?: string; colorName?: string }>) {
    if (v.id && v.colorName) cores.set(v.id, v.colorName);
  }
  return { nome, cores };
}

function rotuloVariacao(
  variant: { id?: string; size?: string; fabric?: string; color?: string; colorName?: string } | undefined,
  info: InfoProduto,
): string {
  const v = variant ?? {};
  return variantLabel({ ...v, colorName: v.colorName ?? (v.id ? info.cores.get(v.id) : undefined) });
}

/**
 * Entrada de peças com etiqueta.
 * - `existente: false`: chegaram peças novas. Cria os códigos e soma no
 *   estoque.
 * - `existente: true`: etiqueta o que já está na loja. Não mexe no número,
 *   só limita a quantidade ao que ainda está sem etiqueta.
 */
export async function entradaPecas(sku: string, quantidade: number, existente: boolean, por: string): Promise<Peca[]> {
  const invRef = inventory(sku);
  const inv = await invRef.get();
  if (!inv.exists) throw new PecaErro('Variação não encontrada no estoque.', 404);
  const data = inv.data()!;
  const productId = String(data.productId ?? '');
  const info = await infoProduto(productId);
  const produto = info.nome;
  const variacao = rotuloVariacao(data.variant, info);
  const em = new Date().toISOString();
  const lote = novoCodigo();
  // Peças de pedidos pagos ainda na prateleira também levam etiqueta.
  const pagas = existente ? ((await pagasNaPrateleira([sku])).get(sku) ?? 0) : 0;

  const criadas = await adminDb.runTransaction(async tx => {
    const atual = await tx.get(invRef);
    if (!atual.exists) throw new PecaErro('Variação não encontrada no estoque.', 404);
    if (existente) {
      const naLoja = Math.max(0, Number(atual.data()!.quantity) || 0) + pagas;
      const etiquetadas = (await tx.get(pecas().where('sku', '==', sku).where('status', '==', 'estoque').select()))
        .size;
      const faltam = naLoja - etiquetadas;
      if (faltam <= 0) throw new PecaErro('Todas as peças desta variação no estoque já têm etiqueta.');
      if (quantidade > faltam) {
        throw new PecaErro(`Só ${faltam} peça${faltam === 1 ? '' : 's'} desta variação ainda sem etiqueta.`);
      }
    }
    const novas: Peca[] = Array.from({ length: quantidade }, () => ({
      codigo: novoCodigo(),
      sku,
      productId,
      produto,
      variacao,
      status: 'estoque',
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
  if (!existente) revalidarEstoque([productId]);
  return criadas;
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
 * Por variação: peças de pedidos pagos ainda na loja que não foram bipadas
 * no pacote. Estão na prateleira (com etiqueta "no estoque"), mas o número
 * do estoque já não as conta, porque saíram quando o pagamento entrou.
 */
async function pagasNaPrateleira(skus: string[]): Promise<Map<string, number>> {
  const quer = new Set(skus);
  const m = new Map<string, number>();
  const pedidos = await adminDb
    .collection('orders')
    .where('status', 'in', [...EMBALANDO])
    .select('items')
    .get();
  const abertos: string[] = [];
  for (const o of pedidos.docs) {
    abertos.push(o.id);
    for (const l of orderStockLines(o.data().items)) {
      if (quer.has(l.sku)) m.set(l.sku, (m.get(l.sku) ?? 0) + l.quantity);
    }
  }
  // Só as peças dos pedidos abertos: a peça bipada fica com status
  // 'pedido' depois do envio, então ler todas as 'pedido' crescia com cada
  // venda da loja.
  for (let i = 0; i < abertos.length; i += IN_MAX) {
    const bipadas = await pecas()
      .where('pedido.orderId', 'in', abertos.slice(i, i + IN_MAX))
      .select('sku', 'status')
      .get();
    for (const d of bipadas.docs) {
      const p = d.data() as Pick<Peca, 'sku' | 'status'>;
      if (p.status === 'pedido' && quer.has(p.sku)) m.set(p.sku, Math.max(0, (m.get(p.sku) ?? 0) - 1));
    }
  }
  return m;
}

/**
 * Saída de peças pelo leitor (venda no balcão, defeito, brinde). Todas ou
 * nenhuma: se uma já saiu, nada muda e a resposta diz qual.
 *
 * Venda e brinde conferem o disponível (o número menos o reservado por
 * pedidos aguardando pagamento): a peça além disso é de outro cliente, e
 * só sai com `confirmado`. O número nunca desce abaixo de zero; as peças
 * que não desceram ficam marcadas (`semBaixa`) para o desfazer não somar.
 */
export async function saidaPecas(
  codigos: string[],
  motivo: MotivoSaida,
  por: string,
  confirmado = false,
): Promise<{ saleId: string }> {
  const em = new Date().toISOString();
  const saleId = `pecas-${novoCodigo()}`;
  const reason = MOTIVO_SAIDA_LABEL[motivo];
  const movidas = await adminDb.runTransaction(async tx => {
    const lista = await lerPecas(tx, codigos);
    const fora = lista.find(l => l.peca.status !== 'estoque');
    if (fora) throw new PecaErro(`A peça ${fora.peca.codigo} já saiu do estoque.`);
    const skus = porSku(lista);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    const descontar = new Map<string, number>();
    invSnaps.forEach((snap, i) => {
      const sku = invRefs[i].id;
      const n = skus.get(sku)!;
      const atual = snap.exists ? Math.max(0, Number(snap.data()!.quantity) || 0) : 0;
      const reservado = snap.exists ? Math.max(0, Number(snap.data()!.reserved) || 0) : 0;
      if (snap.exists && motivo !== 'defeito' && !confirmado && n > atual - reservado) {
        const peca = lista.find(l => l.peca.sku === sku)!.peca;
        const livre = Math.max(0, atual - reservado);
        throw new PecaErro(
          `O estoque de ${peca.produto} (${peca.variacao}) tem ${plural(livre, 'peça livre', 'peças livres')} para venda: as outras são de pedidos do site, ou o número está desatualizado.`,
          409,
          'reservada',
        );
      }
      descontar.set(sku, Math.min(n, atual));
    });
    const usadas = new Map<string, number>();
    for (const { ref, peca } of lista) {
      const u = usadas.get(peca.sku) ?? 0;
      usadas.set(peca.sku, u + 1);
      const semBaixa = u >= (descontar.get(peca.sku) ?? 0);
      tx.update(ref, { status: 'saida', saida: { motivo, em, por, ...(semBaixa ? { semBaixa: true } : {}) } });
    }
    invSnaps.forEach((snap, i) => {
      const d = descontar.get(invRefs[i].id) ?? 0;
      if (!snap.exists || d === 0) return;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(-d),
        history: FieldValue.arrayUnion(log('out', d, reason, por, em, saleId)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return lista;
  });
  revalidarEstoque(movidas.map(l => l.peca.productId));
  return { saleId };
}

/**
 * Inventário: peças que não apareceram na prateleira saem do estoque como
 * perdidas. O número só desce pelo que ele ainda contava: uma etiqueta que
 * sobrou de pedido enviado sem bipar já tinha saído na venda, e descontar
 * de novo deixaria o estoque abaixo do real. As que não baixam o número
 * ficam marcadas (`semBaixa`) para, se aparecerem, também não somarem.
 */
export async function marcarPerdidas(codigos: string[], por: string): Promise<{ baixa: number }> {
  const em = new Date().toISOString();
  const saleId = `inventario-${novoCodigo()}`;
  const previa = await adminDb.getAll(...codigos.map(c => pecas().doc(c)));
  const skusPrevia = [...new Set(previa.filter(s => s.exists).map(s => (s.data() as Peca).sku))];
  const pagas = await pagasNaPrateleira(skusPrevia);
  let baixa = 0;
  const movidas = await adminDb.runTransaction(async tx => {
    baixa = 0;
    const lista = await lerPecas(tx, codigos);
    const fora = lista.find(l => l.peca.status !== 'estoque');
    if (fora) throw new PecaErro(`A peça ${fora.peca.codigo} não está mais no estoque. Confira de novo.`);
    const skus = porSku(lista);
    const invRefs = [...skus.keys()].map(inventory);
    const invSnaps = await tx.getAll(...invRefs);
    const etiquetadas = await Promise.all(
      [...skus.keys()].map(
        async sku => (await tx.get(pecas().where('sku', '==', sku).where('status', '==', 'estoque').select())).size,
      ),
    );
    const descontar = new Map<string, number>();
    invSnaps.forEach((snap, i) => {
      const sku = invRefs[i].id;
      const n = skus.get(sku)!;
      const quantidade = snap.exists ? Math.max(0, Number(snap.data()!.quantity) || 0) : 0;
      const d = baixaDasPerdidas({ perdidas: n, quantidade, etiquetadas: etiquetadas[i], pagas: pagas.get(sku) ?? 0 });
      descontar.set(sku, d);
      if (!snap.exists || d === 0) return;
      baixa += d;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(-d),
        history: FieldValue.arrayUnion(log('out', d, MOTIVO_SAIDA_LABEL.perdida, por, em, saleId)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    const usadas = new Map<string, number>();
    for (const { ref, peca } of lista) {
      const u = usadas.get(peca.sku) ?? 0;
      usadas.set(peca.sku, u + 1);
      const semBaixa = u >= (descontar.get(peca.sku) ?? 0);
      tx.update(ref, {
        status: 'saida',
        saida: { motivo: 'perdida', em, por, ...(semBaixa ? { semBaixa: true } : {}) },
      });
    }
    return lista;
  });
  if (baixa > 0) revalidarEstoque(movidas.map(l => l.peca.productId));
  return { baixa };
}

/** Prazo para desfazer uma saída bipada por engano. */
const DESFAZER_MS = 30 * 60_000;

/**
 * Volta para o estoque peças que saíram por engano há pouco (até 30 min) ou
 * que o inventário deu como perdidas e apareceram (a qualquer hora).
 */
export async function desfazerSaida(codigos: string[], por: string, agora = Date.now()): Promise<void> {
  const em = new Date(agora).toISOString();
  const movidas = await adminDb.runTransaction(async tx => {
    const lista = await lerPecas(tx, codigos);
    for (const { peca } of lista) {
      if (peca.status !== 'saida' || !peca.saida) {
        throw new PecaErro(`A peça ${peca.codigo} não está numa saída que dê para desfazer.`);
      }
      if (peca.saida.motivo !== 'perdida' && agora - Date.parse(peca.saida.em) > DESFAZER_MS) {
        throw new PecaErro(`A saída da peça ${peca.codigo} foi há mais de 30 minutos. Use a entrada de estoque.`);
      }
    }
    const achadas = lista.every(l => l.peca.saida?.motivo === 'perdida');
    // Perdida que não tinha baixado o número volta sem somar (ver marcarPerdidas).
    const skus = porSku(lista.filter(l => !l.peca.saida?.semBaixa));
    const invRefs = [...skus.keys()].map(inventory);
    // Todas as leituras antes de qualquer gravação (regra das transações).
    const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
    for (const { ref } of lista) tx.update(ref, { status: 'estoque', saida: FieldValue.delete() });
    invSnaps.forEach((snap, i) => {
      if (!snap.exists) return;
      const n = skus.get(invRefs[i].id)!;
      const motivo = achadas ? 'Peça encontrada no inventário' : 'Desfeito: saída bipada por engano';
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(n),
        history: FieldValue.arrayUnion(log('in', n, motivo, por, em, `desfeito-${novoCodigo()}`)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return lista;
  });
  revalidarEstoque(movidas.map(l => l.peca.productId));
}

/* ── Peças do pedido ──────────────────────────────────────────────────── */

export async function pecasDoPedido(orderId: string): Promise<Peca[]> {
  const snap = await pecas().where('pedido.orderId', '==', orderId).where('status', '==', 'pedido').get();
  return snap.docs.map(d => d.data() as Peca).sort((a, b) => (a.pedido?.em ?? '').localeCompare(b.pedido?.em ?? ''));
}

/**
 * Bipa uma peça para o pacote do pedido. Só aceita a variação certa e até a
 * quantidade comprada: é o que impede mandar o tamanho ou a cor errada. O
 * número do estoque não muda (já saiu quando o pagamento entrou).
 */
export async function ligarPecaAoPedido(orderId: string, codigo: string, por: string): Promise<Peca> {
  const em = new Date().toISOString();
  const orderRef = adminDb.collection('orders').doc(orderId);
  return adminDb.runTransaction(async tx => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new PecaErro('Pedido não encontrado.', 404);
    if (!EMBALANDO.has(order.data()!.status)) {
      throw new PecaErro('Só dá para bipar peças de pedido pago que ainda não saiu da loja.');
    }
    const [{ ref, peca }] = await lerPecas(tx, [codigo]);
    if (peca.status === 'pedido' && peca.pedido?.orderId === orderId) {
      throw new PecaErro('Essa peça já está neste pacote.');
    }
    if (peca.status !== 'estoque') {
      throw new PecaErro(`Essa peça ${peca.status === 'pedido' ? 'já está em outro pedido' : 'já saiu do estoque'}.`);
    }
    const linha = orderStockLines(order.data()!.items).find(l => l.sku === peca.sku);
    if (!linha) throw new PecaErro(`Peça errada: este pedido não tem ${peca.produto} (${peca.variacao}).`);
    const ja = (
      await tx.get(
        pecas()
          .where('pedido.orderId', '==', orderId)
          .where('sku', '==', peca.sku)
          .where('status', '==', 'pedido')
          .select(),
      )
    ).size;
    if (ja >= linha.quantity) {
      throw new PecaErro(
        `Este pedido só tem ${plural(linha.quantity, 'peça', 'peças')} de ${peca.produto} (${peca.variacao}), e já foram bipadas.`,
      );
    }
    const nova: Peca = { ...peca, status: 'pedido', pedido: { orderId, em, por } };
    tx.update(ref, { status: 'pedido', pedido: nova.pedido });
    return nova;
  });
}

/** Tira do pacote uma peça bipada por engano (pedido ainda na loja). */
export async function soltarPecaDoPedido(orderId: string, codigo: string): Promise<void> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  await adminDb.runTransaction(async tx => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new PecaErro('Pedido não encontrado.', 404);
    if (!EMBALANDO.has(order.data()!.status)) throw new PecaErro('O pedido já saiu da loja: as peças ficam com ele.');
    const [{ ref, peca }] = await lerPecas(tx, [codigo]);
    if (peca.status !== 'pedido' || peca.pedido?.orderId !== orderId) {
      throw new PecaErro('Essa peça não está neste pacote.');
    }
    tx.update(ref, { status: 'estoque', pedido: FieldValue.delete() });
  });
}

/**
 * Pedido cancelado com as peças de volta na loja (ou apagado antes de
 * entregar): as peças bipadas no pacote voltam a ser do estoque. O número
 * do estoque já voltou no fluxo do pedido; aqui só muda o status da peça.
 * Melhor esforço: uma falha não pode desfazer o cancelamento.
 */
export async function liberarPecasDoPedido(orderId: string): Promise<void> {
  try {
    const snap = await pecas().where('pedido.orderId', '==', orderId).where('status', '==', 'pedido').get();
    if (snap.empty) return;
    const batch = adminDb.batch();
    for (const d of snap.docs) batch.update(d.ref, { status: 'estoque', pedido: FieldValue.delete() });
    await batch.commit();
  } catch (err) {
    console.error('[pecas] não liberou as peças do pedido %s:', orderId, err);
  }
}

/* ── Inventário por varredura ─────────────────────────────────────────── */

interface ResumoInventario {
  /** No sistema como "no estoque", mas não foram bipadas. */
  faltando: Peca[];
  /** Bipadas, mas o sistema diz que saíram (ou estão num pedido). */
  foraDoLugar: Peca[];
  /** Etiquetas lidas que não existem no sistema. */
  desconhecidos: string[];
  /** Por variação conferida: peças no estoque sem etiqueta (o número diz mais do que as etiquetas). */
  semEtiqueta: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>;
  lidas: number;
}

/**
 * Compara as etiquetas bipadas na prateleira com o que o sistema diz. Não
 * muda nada: a pessoa vê a lista e decide (marcar como perdidas, devolver
 * ao estoque as que apareceram). `skus` limita a conferência a essas
 * variações; sem ele, confere a loja toda.
 */
export async function conferirInventario(codigos: string[], skus: string[] | null): Promise<ResumoInventario> {
  const lidas = new Set(codigos);
  const noEstoque = (await pecas().where('status', '==', 'estoque').get()).docs.map(d => d.data() as Peca);
  const escopo = skus ? new Set(skus) : null;
  const dentro = (sku: string) => !escopo || escopo.has(sku);

  const faltando = noEstoque.filter(p => dentro(p.sku) && !lidas.has(p.codigo));
  const conhecidas = new Set(noEstoque.map(p => p.codigo));
  const outras = [...lidas].filter(c => !conhecidas.has(c));
  const outrasSnaps = outras.length ? await adminDb.getAll(...outras.map(c => pecas().doc(c))) : [];
  const foraDoLugar: Peca[] = [];
  const desconhecidos: string[] = [];
  outrasSnaps.forEach((s, i) => {
    if (s.exists) foraDoLugar.push(s.data() as Peca);
    else desconhecidos.push(outras[i]);
  });

  // Sem etiqueta = o que a loja tem dessa variação (o número do estoque mais
  // as peças de pedidos pagos ainda na prateleira) menos as etiquetadas.
  const etiquetadas = new Map<string, number>();
  for (const p of noEstoque) etiquetadas.set(p.sku, (etiquetadas.get(p.sku) ?? 0) + 1);
  const invs = escopo
    ? (await adminDb.getAll(...[...escopo].map(inventory), { fieldMask: INV_CAMPOS })).filter(d => d.exists)
    : (
        await adminDb
          .collection('inventory')
          .select(...INV_CAMPOS)
          .get()
      ).docs;
  const pagas = await pagasNaPrateleira(invs.map(d => d.id));
  const infos = new Map<string, InfoProduto>();
  const semEtiqueta: ResumoInventario['semEtiqueta'] = [];
  for (const inv of invs) {
    const data = inv.data()!;
    const n = Math.max(0, Number(data.quantity) || 0) + (pagas.get(inv.id) ?? 0) - (etiquetadas.get(inv.id) ?? 0);
    if (n <= 0) continue;
    const productId = String(data.productId ?? '');
    if (!infos.has(productId)) infos.set(productId, await infoProduto(productId));
    const info = infos.get(productId)!;
    semEtiqueta.push({ sku: inv.id, produto: info.nome, variacao: rotuloVariacao(data.variant, info), quantidade: n });
  }
  semEtiqueta.sort((a, b) => a.produto.localeCompare(b.produto) || a.variacao.localeCompare(b.variacao));
  return { faltando, foraDoLugar, desconhecidos, semEtiqueta, lidas: lidas.size };
}
