import { useState, useRef } from 'react';

import { hexToColorName, sampleDominantColor } from '@/lib/catalog/colorNames';
import { FABRICS } from '@/lib/catalog/productOptions';
import { vibrate } from '@/lib/shared/haptics';

import type { ProductBasics } from './productBasics';
import { makeVariantId, type ImgEntry, type FabricRow } from './shared';

// Fotos e linhas de tecido e cor (as variações do produto).
export function useProductVariants({ initial, isEdit }: ProductBasics) {
  const [images, setImages] = useState<ImgEntry[]>((initial?.images ?? []).map(url => ({ dataUrl: url, url })));
  const [removedUrls, setRemovedUrls] = useState<string[]>([]);

  // ── Tecidos: chips de múltipla seleção. Marcar um tecido cria a linha
  // (fabric+color+qty) na hora; desmarcar remove — mas guarda a cor/qty
  // que a pessoa já tinha digitado (qtyMemory) caso marque de novo.
  const initialRows: FabricRow[] = (initial?.variants ?? []).map(v => ({
    fabric: v.fabric ?? FABRICS[0],
    color: v.color || '#E8DCC8',
    colorName: v.colorName || hexToColorName(v.color || '#E8DCC8'),
    qty: 0,
  }));
  // Produto novo já começa com a única linha (malha): ninguém precisa
  // escolher tecido, só a cor e o estoque.
  const [rows, setRows] = useState<FabricRow[]>(() =>
    initialRows.length > 0 || isEdit ? initialRows : [{ fabric: FABRICS[0], color: '#E8DCC8', colorName: '', qty: 1 }],
  );

  // ID das variações que JÁ existem: produtos publicados a partir de
  // rascunho/CSV usam "v1", não o `${tamanho}_${tecido}` deste formulário.
  // Sem reaproveitar o ID, abrir um desses produtos marcava a variação como
  // "removida" e salvar apagava o estoque dela (criando outra zerada).
  const [existingVariantIds] = useState(
    () => new Map((initial?.variants ?? []).map(v => [`${v.size}|${v.fabric ?? FABRICS[0]}`, v.id])),
  );
  const variantIdFor = (s: string, fabric: string) =>
    existingVariantIds.get(`${s}|${fabric}`) ?? makeVariantId(s, fabric);
  const rowMemoryRef = useRef<Map<string, FabricRow>>(new Map(initialRows.map(r => [r.fabric, r])));

  function toggleFabric(fabric: string) {
    vibrate();
    setRows(prev => {
      const exists = prev.some(r => r.fabric === fabric);
      if (exists) {
        // Guarda o estado atual antes de remover, pra devolver se marcar de novo
        const row = prev.find(r => r.fabric === fabric);
        if (row) rowMemoryRef.current.set(fabric, row);
        return prev.filter(r => r.fabric !== fabric);
      }
      const remembered = rowMemoryRef.current.get(fabric);
      const fallbackHex = '#E8DCC8';
      const newRow: FabricRow = remembered ?? {
        fabric,
        color: fallbackHex,
        colorName: '',
        qty: 1,
      };
      // Se não tinha memória (tecido novo pra essa sessão) e já existe
      // foto, tenta adivinhar a cor sozinho a partir da capa — a pessoa
      // não precisa saber que existe um jeito de "pegar cor da foto",
      // já vem pronto, só ajusta se não bater.
      if (!remembered && images[0]) {
        sampleDominantColor(images[0].dataUrl)
          .then(hex => {
            if (!hex) return;
            setRows(cur => cur.map(r => (r.fabric === fabric && r.color === fallbackHex ? { ...r, color: hex } : r)));
          })
          .catch(() => {});
      }
      return [...prev, newRow];
    });
  }

  function updateRow(fabric: string, patch: Partial<FabricRow>) {
    setRows(prev => prev.map(r => (r.fabric === fabric ? { ...r, ...patch } : r)));
  }
  // A cor é escrita por quem cadastra: sem nome, o produto não sai.
  const colorUnchosen = rows.some(r => !r.colorName.trim());

  return {
    images,
    setImages,
    removedUrls,
    setRemovedUrls,
    initialRows,
    rows,
    setRows,
    existingVariantIds,
    variantIdFor,
    rowMemoryRef,
    toggleFabric,
    updateRow,
    colorUnchosen,
  };
}

export type ProductVariants = ReturnType<typeof useProductVariants>;
