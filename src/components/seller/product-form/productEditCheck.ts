import { collection, doc, getDocFromServer, getDocsFromServer, query, where } from 'firebase/firestore';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { removedVariants, type VariantStock } from '@/lib/catalog/removedVariants';
import { db } from '@/lib/firebase/db';

/** Hora de um updatedAt do Firestore; null quando não há. */
function stamp(value: unknown): number | null {
  const v = value as { toMillis?: () => number } | null | undefined;
  return typeof v?.toMillis === 'function' ? v.toMillis() : null;
}

/**
 * Antes de salvar a edição, com o servidor (nunca a cópia do aparelho): o
 * estoque das variações que saem e se outra pessoa mudou o produto depois que
 * esta tela abriu. O formulário grava tudo, então o preço, as fotos e o
 * "escondido" de outra pessoa voltavam atrás sem aviso.
 */
export async function checkProductEdit({
  productId,
  openedAt,
  ownRetry,
  keptVariantIds,
}: {
  productId: string;
  openedAt: unknown;
  /** Já tentou gravar daqui: a mudança encontrada pode ser a própria. */
  ownRetry: boolean;
  keptVariantIds: string[];
}): Promise<{ error?: string; savedSkus: Set<string>; removed: string[] } | null> {
  const fail = (error: string) => ({ error, savedSkus: new Set<string>(), removed: [] });
  const stockNow: Record<string, VariantStock> = {};
  let current: Awaited<ReturnType<typeof getDocFromServer>>;
  try {
    const [stock, product] = await Promise.all([
      getDocsFromServer(query(collection(db, 'inventory'), where('productId', '==', productId))),
      getDocFromServer(doc(db, 'products', productId)),
    ]);
    stock.forEach(d => {
      stockNow[d.id] = { quantity: d.data().quantity ?? 0, reserved: d.data().reserved ?? 0 };
    });
    current = product;
  } catch (e) {
    console.error(e);
    return fail(
      navigator.onLine === false
        ? 'Sem internet. O produto continua aqui; tente salvar de novo quando a conexão voltar.'
        : 'Não deu para conferir o estoque. Tente salvar de novo.',
    );
  }
  if (!current.exists()) return fail('Este produto foi apagado em outro aparelho.');

  const before = stamp(openedAt);
  const now = stamp(current.get('updatedAt'));
  if (!ownRetry && now !== null && now !== before) {
    const { confirmed } = await confirmDialog({
      message: 'Este produto mudou depois que você abriu.',
      detail:
        'A mudança foi feita em outra tela ou por outra pessoa. Se salvar por cima, vale o que está aqui, inclusive preço, fotos e se aparece na loja.',
      confirmLabel: 'Salvar por cima',
      cancelLabel: 'Voltar',
      variant: 'danger',
    });
    if (!confirmed) return null;
  }

  const gone = removedVariants(productId, stockNow, keptVariantIds);
  // Pedido aguardando pagamento segura essa variação: a regra não deixa
  // apagar o estoque, e tirar a variação do produto escondia esse
  // estoque quando o pedido fosse cancelado.
  if (gone.reservadas.length > 0) {
    return fail(
      gone.reservadas.length === 1
        ? 'Uma variação que você tirou tem pedido aguardando pagamento. Mantenha a variação até o pedido ser pago ou cancelado.'
        : `${gone.reservadas.length} variações que você tirou têm pedido aguardando pagamento. Mantenha as variações até os pedidos serem pagos ou cancelados.`,
    );
  }
  if (gone.comEstoque.length > 0) {
    const count = gone.comEstoque.length;
    const { confirmed } = await confirmDialog({
      message: `${count === 1 ? 'Uma variação removida ainda tem' : `${count} variações removidas ainda têm`} estoque cadastrado.`,
      detail: 'Se continuar, esse estoque será apagado permanentemente.',
      confirmLabel: 'Continuar mesmo assim',
      variant: 'danger',
    });
    if (!confirmed) return null;
  }
  return { savedSkus: new Set(Object.keys(stockNow)), removed: gone.removidas };
}
