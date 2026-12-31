import {
  doc,
  updateDoc,
  serverTimestamp,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  collection,
  query,
  where,
  getDocs,
  type DocumentReference,
} from 'firebase/firestore';
import { useState, useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { productInternalPath } from '@/lib/catalog/productInternal';
import { FABRICS } from '@/lib/catalog/productOptions';
import { removedVariants, type VariantStock } from '@/lib/catalog/removedVariants';
import { sitePriceCents, siteRuleFrom } from '@/lib/catalog/sitePrice';
import { db } from '@/lib/firebase/db';
import { loadStoreSettings } from '@/lib/hooks/useStoreSettings';
import { callApi } from '@/lib/platform/callApi';
import { vibrate } from '@/lib/shared/haptics';
import { parseBRL } from '@/lib/shared/parseBRL';
import { formatProductName } from '@/lib/shared/textFormat';
import { staffActor } from '@/lib/staff/staffActor';
import { setStaffPref } from '@/lib/staff/staffPrefs';

import type { ColorCheckState } from './colorCheck';
import type { FormDraft } from './formDraft';
import type { FormNavigation } from './formNavigation';
import type { FormStatus } from './formStatus';
import type { ProductBasics } from './productBasics';
import { deletePhotos, uploadPhotos } from './productPhotos';
import type { ProductSpecs } from './productSpecs';
import type { ProductVariants } from './productVariants';
import type { ProductWeight } from './productWeight';
import { rememberSaved } from './savedNotice';
import { colorFieldKey, parseDecimal } from './shared';
import type { StartAnother } from './startAnother';

// Salvar o produto (novo ou edição) e começar outro parecido.
export function useProductSubmit({
  initial,
  router,
  user,
  isEdit,
  setTouched,
  name,
  description,
  price,
  priceRule,
  priceRuleReady,
  category,
  tags,
  active,
  size,
  fronhaCount,
  yarnCount,
  composition,
  weightGsm,
  certifications,
  setMoreOpen,
  weightKg,
  images,
  removedUrls,
  rows,
  variantIdFor,
  colorUnchosen,
  colorPending,
  colorPendingMsg,
  finalColorName,
  saving,
  setSaving,
  setError,
  setCreated,
  setFieldError,
  existingSkus,
  clearDraft,
  priceValid,
  weightKgValid,
  failField,
  startAnother,
}: ProductBasics &
  ProductSpecs &
  ProductWeight &
  ProductVariants &
  ColorCheckState &
  FormStatus &
  FormDraft &
  FormNavigation &
  StartAnother) {
  const [successToast, setSuccessToast] = useState('');
  // Fotos novas enviadas até agora, enquanto salva (null fora do envio).
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const pendingNewRef = useRef<DocumentReference | null>(null);
  const pendingCreatedIdRef = useRef('');

  async function handleSubmit(mode: 'list' | 'another' = 'list') {
    // O botão fica com aria-disabled enquanto salva: o toque repetido para aqui.
    if (saving) return;
    // Na mesma ordem da tela, de cima para baixo.
    if (images.length === 0) return failField('fotos', 'Tire pelo menos uma foto do produto.', 'fotos');
    if (!name.trim()) return failField('nome', 'Escreva o nome do produto.', 'nome');
    if (!priceValid) {
      return failField(
        'preco',
        price ? 'Preço inválido. Digite só o valor, por exemplo 89,90.' : 'Digite o preço de venda.',
        'preco',
      );
    }
    if (!weightKgValid) {
      setMoreOpen(true);
      return failField('peso', 'Digite o peso de uma peça em kg, por exemplo 1,2.', 'peso');
    }
    if (rows.length === 0 || colorUnchosen) {
      return failField(
        'cor',
        rows.length === 0 ? 'Escolha a cor do produto.' : 'Escreva o nome da cor.',
        colorFieldKey(rows[0]?.fabric ?? FABRICS[0]),
      );
    }
    if (colorPending) return failField('cor', colorPendingMsg, colorFieldKey(rows[0]?.fabric ?? FABRICS[0]));

    // A confirmação vem antes de qualquer upload ou exclusão: cancelar aqui
    // não pode deixar nada pela metade. Com o estoque lido agora, não o
    // carregado ao abrir: aquela leitura pode ter falhado ou estar velha, e
    // aí a variação saía do produto sem confirmação, com o estoque fantasma.
    let savedSkus = new Set<string>();
    let removedNow: string[] = [];
    if (isEdit) {
      const productId = initial!.id!;
      const stockNow: Record<string, VariantStock> = {};
      try {
        (await getDocs(query(collection(db, 'inventory'), where('productId', '==', productId)))).forEach(d => {
          stockNow[d.id] = { quantity: d.data().quantity ?? 0, reserved: d.data().reserved ?? 0 };
        });
      } catch (e) {
        console.error(e);
        setError(
          navigator.onLine === false
            ? 'Sem internet. O produto continua aqui; tente salvar de novo quando a conexão voltar.'
            : 'Não deu para conferir o estoque. Tente salvar de novo.',
        );
        return;
      }
      savedSkus = new Set(Object.keys(stockNow));
      const current = removedVariants(
        productId,
        stockNow,
        rows.map(r => variantIdFor(size, r.fabric)),
      );
      // Pedido aguardando pagamento segura essa variação: a regra não deixa
      // apagar o estoque, e tirar a variação do produto escondia esse
      // estoque quando o pedido fosse cancelado.
      if (current.reservadas.length > 0) {
        setError(
          current.reservadas.length === 1
            ? 'Uma variação que você tirou tem pedido aguardando pagamento. Mantenha a variação até o pedido ser pago ou cancelado.'
            : `${current.reservadas.length} variações que você tirou têm pedido aguardando pagamento. Mantenha as variações até os pedidos serem pagos ou cancelados.`,
        );
        return;
      }
      removedNow = current.removidas;
      if (current.comEstoque.length > 0) {
        const count = current.comEstoque.length;
        const { confirmed: ok } = await confirmDialog({
          message: `${count === 1 ? 'Uma variação removida ainda tem' : `${count} variações removidas ainda têm`} estoque cadastrado.`,
          detail: 'Se continuar, esse estoque será apagado permanentemente.',
          confirmLabel: 'Continuar mesmo assim',
          variant: 'danger',
        });
        if (!ok) return;
      }
    }

    setSaving(true);
    setError('');
    setFieldError(null);
    // Configurações ainda não chegaram (internet ruim): sem o acréscimo do
    // site, o produto saía com o preço da loja física, sem aviso.
    let rule = priceRule;
    if (!priceRuleReady) {
      try {
        rule = siteRuleFrom(
          await Promise.race([
            loadStoreSettings(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8_000)),
          ]),
        );
      } catch {
        setSaving(false);
        setError('Não deu para ler o acréscimo do site nas Configurações. Confira a internet e salve de novo.');
        return;
      }
    }
    try {
      // Fotos removidas só são apagadas DEPOIS que o produto foi salvo.
      // Antes a exclusão começava junto com o upload: se o salvamento
      // falhasse (ou o vendedor cancelasse a confirmação acima), o produto
      // ficava apontando pra fotos que já não existiam.
      const deleteOldPhotos = () => deletePhotos(removedUrls);

      const uploaded = await uploadPhotos(images, (done, total) => setPhotoProgress({ done, total }));
      setPhotoProgress(null);
      const uploadedUrls: string[] = uploaded.filter((u): u is string => !!u);

      const priceCents = Math.round(parseBRL(price) * 100);
      const tagArr = tags
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);
      const builtVariants = rows.map(({ fabric, color, colorName }) => ({
        id: variantIdFor(size, fabric),
        size,
        fabric,
        color,
        colorName: finalColorName(colorName),
      }));

      // O preço da loja física vai para o interno (só a equipe lê); o
      // produto é público. Ver lib/catalog/productInternal.ts.
      const internalData = { storePrice: priceCents, updatedAt: serverTimestamp() };
      const data = {
        name: formatProductName(name),
        description,
        price: sitePriceCents(priceCents, rule),
        weightKg: parseDecimal(weightKg),
        category,
        tags: tagArr,
        images: uploadedUrls,
        active,
        variants: builtVariants,
        updatedAt: serverTimestamp(),
        ...(yarnCount ? { yarnCount } : {}),
        ...(composition ? { composition } : {}),
        ...(weightGsm ? { weightGsm: parseInt(weightGsm) } : {}),
        ...(certifications
          ? {
              certifications: certifications
                .split(',')
                .map(s => s.trim())
                .filter(Boolean),
            }
          : {}),
        ...(category === 'Jogos de cama' ? { fronhaCount } : {}),
      };

      if (isEdit) {
        const productId = initial!.id!;
        // skusSalvos vem da leitura feita antes da confirmação: a lista
        // carregada ao abrir o formulário pode ter falhado, e aí o setDoc
        // abaixo zerava a quantidade de uma variação existente.

        // Grava tudo em paralelo — antes eram writes sequenciais (1 por
        // tecido + 1 por SKU removido, um de cada vez), o que somava
        // segundos numa conexão de celular pra produtos com vários
        // tecidos. Promise.all despacha todas as escritas de uma vez.
        // Produto e preço da loja juntos; sai do produto o storePrice antigo.
        const priceBatch = writeBatch(db);
        priceBatch.update(doc(db, 'products', productId), { ...data, storePrice: deleteField() });
        priceBatch.set(doc(db, productInternalPath(productId)), internalData, { merge: true });
        await Promise.all([
          priceBatch.commit(),
          ...removedNow.map(sku =>
            deleteDoc(doc(db, 'inventory', sku)).catch(err => {
              // Reserva que chegou depois da leitura acima: a regra recusa.
              console.warn('[ProductForm] não foi possível apagar o estoque da variação removida', sku, err);
            }),
          ),
          ...rows
            .map(r => ({ variantId: variantIdFor(size, r.fabric), r }))
            .filter(({ variantId }) => !savedSkus.has(`${productId}_${variantId}`))
            .map(({ variantId, r }) =>
              setDoc(doc(db, 'inventory', `${productId}_${variantId}`), {
                productId,
                sku: `${productId}_${variantId}`,
                variant: {
                  id: variantId,
                  size,
                  fabric: r.fabric,
                  color: r.color,
                  colorName: finalColorName(r.colorName),
                },
                quantity: 0,
                reserved: 0,
                lowStockThreshold: 3,
                history: [],
                updatedAt: serverTimestamp(),
              }),
            ),
          // Cor trocada numa variação que já existe: o estoque guarda o nome
          // também (alerta de estoque baixo), senão ficava o antigo.
          ...rows.flatMap(r => {
            const sku = `${productId}_${variantIdFor(size, r.fabric)}`;
            const current = existingSkus[sku];
            const colorName = finalColorName(r.colorName);
            if (!current || (current.colorName === colorName && current.color === r.color)) return [];
            // Só o rótulo: se a regra recusar (estoque antigo sem algum
            // campo), o produto salva mesmo assim.
            return [
              updateDoc(doc(db, 'inventory', sku), {
                'variant.color': r.color,
                'variant.colorName': colorName,
                updatedAt: serverTimestamp(),
              }).catch(err => console.warn('[ProductForm] não foi possível atualizar a cor no estoque', sku, err)),
            ];
          }),
        ]);
      } else {
        // Mesmo ID em novas tentativas: se o produto foi gravado e o estoque
        // falhou (conexão ruim), salvar de novo completa ESTE produto em vez
        // de criar um duplicado ativo e sem estoque.
        const newRef = pendingNewRef.current ?? doc(collection(db, 'products'));
        pendingNewRef.current = newRef;
        const createBatch = writeBatch(db);
        createBatch.set(newRef, { ...data, createdAt: serverTimestamp() });
        createBatch.set(doc(db, productInternalPath(newRef.id)), internalData, { merge: true });
        await createBatch.commit();
        await Promise.all(
          rows.map(r => {
            const variantId = variantIdFor(size, r.fabric);
            const sku = `${newRef.id}_${variantId}`;
            return setDoc(doc(db, 'inventory', sku), {
              productId: newRef.id,
              sku,
              variant: {
                id: variantId,
                size,
                fabric: r.fabric,
                color: r.color,
                colorName: finalColorName(r.colorName),
              },
              quantity: r.qty,
              reserved: 0,
              lowStockThreshold: 3,
              // Estoque inicial também entra no histórico (antes o número
              // aparecia sem nenhuma movimentação que o explicasse).
              history:
                r.qty > 0
                  ? [
                      {
                        type: 'in',
                        quantity: r.qty,
                        reason: 'Estoque inicial (cadastro do produto)',
                        date: new Date().toISOString(),
                        by: staffActor(user),
                      },
                    ]
                  : [],
              updatedAt: serverTimestamp(),
            });
          }),
        );
      }
      await deleteOldPhotos();
      // A loja mostra o produto atualizado na hora (sem esperar o ISR).
      const savedId = isEdit ? initial!.id! : pendingNewRef.current?.id;
      if (savedId) {
        callApi('/api/painel/revalidate-store', { method: 'POST', body: { productId: savedId } }).catch(() => {
          /* best-effort */
        });
      }
      pendingCreatedIdRef.current = pendingNewRef.current?.id ?? '';
      pendingNewRef.current = null;
      clearDraft();
      if (!isEdit && user) {
        // Grava categoria/tamanho/tecidos como padrão pro próximo cadastro
        // dessa pessoa — mesmo em outro dia/sessão, não só dentro deste
        // lote. Fire-and-forget, não trava o fluxo de salvar por causa
        // disso.
        setStaffPref(user.uid, 'lastCategory', category).catch(() => {});
        setStaffPref(user.uid, 'lastSize', size).catch(() => {});
        setStaffPref(
          user.uid,
          'lastFabrics',
          rows.map(r => r.fabric),
        ).catch(() => {});
      }
      if (mode === 'another' && !isEdit) {
        vibrate([12, 40, 12]);
        setSuccessToast(`"${data.name}" criado!`);
        setTimeout(() => setSuccessToast(''), 3000);
        startAnother();
      } else if (!isEdit) {
        vibrate([12, 40, 12]);
        setCreated({ id: pendingCreatedIdRef.current, name: data.name, active });
        window.scrollTo({ top: 0 });
      } else {
        vibrate();
        setTouched(false);
        rememberSaved(`Alterações salvas em "${data.name}".`);
        router.push('/painel/produtos');
      }
    } catch (e) {
      console.error(e);
      setError(
        navigator.onLine === false
          ? 'Sem internet. O produto continua aqui; tente salvar de novo quando a conexão voltar.'
          : 'Não deu para salvar. Tente de novo; nada do que você preencheu foi perdido.',
      );
    } finally {
      setSaving(false);
      setPhotoProgress(null);
    }
  }
  return { successToast, setSuccessToast, photoProgress, pendingNewRef, pendingCreatedIdRef, handleSubmit };
}

export type ProductSubmit = ReturnType<typeof useProductSubmit>;
