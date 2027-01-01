import { collection, query, limit as fbLimit, getDocsFromServer } from 'firebase/firestore';
import { useState, useEffect } from 'react';

import { colorKey, formatColorName, matchColorName } from '@/lib/catalog/colorNameMatch';
import { TEXTILE_COLORS } from '@/lib/catalog/colorNames';
import { db } from '@/lib/firebase/db';

import type { ColorCheck } from '../ColorNameField';
import type { ProductBasics } from './productBasics';
import type { ProductVariants } from './productVariants';

// Conferência do nome da cor contra as cores que a loja já usa.
export function useColorCheck({ initial, rows }: ProductBasics & ProductVariants) {
  // ── Conferência do nome da cor contra as cores que a loja já usa ──
  // Evita a mesma cor escrita de jeitos diferentes ("azul marinho",
  // "Azul Marinho", "Azul marinhoo") virar cores diferentes na loja.
  const [storeColors, setStoreColors] = useState<string[] | null>(null);
  useEffect(() => {
    getDocsFromServer(query(collection(db, 'products'), fbLimit(500)))
      .then(snap => {
        const byKey = new Map<string, string>();
        snap.forEach(d => {
          if (d.id === initial?.id) return;
          for (const v of (d.data().variants ?? []) as Array<{ colorName?: string }>) {
            const n = v.colorName?.trim();
            if (n && !byKey.has(colorKey(n))) byKey.set(colorKey(n), formatColorName(n));
          }
        });
        setStoreColors([...byKey.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')));
      })
      .catch(() => setStoreColors(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [keptTypos, setKeptTypos] = useState<Set<string>>(new Set());
  const [confirmedNew, setConfirmedNew] = useState<Set<string>>(new Set());
  const [initialColorKeys] = useState(() => new Set((initial?.variants ?? []).map(v => colorKey(v.colorName ?? ''))));
  const paletteNames = TEXTILE_COLORS.map(c => c.name);

  function checkColor(colorName: string): ColorCheck {
    if (!colorName.trim()) return { state: 'empty' };
    const key = colorKey(colorName);
    // Sem a lista da loja (carregando ou sem rede) não trava o cadastro;
    // na edição, a cor que o produto já tinha não é questionada.
    if (!storeColors || initialColorKeys.has(key)) return { state: 'ok' };
    const m = matchColorName(colorName, storeColors);
    if (m.kind === 'same') return { state: 'existing', name: m.name };
    if (m.kind === 'typo' && !keptTypos.has(key)) return { state: 'typo', name: m.name };
    if (confirmedNew.has(key)) return { state: 'ok' };
    const p = matchColorName(colorName, paletteNames);
    const spelling = p.kind === 'typo' ? p.name : undefined;
    return { state: 'new', spelling };
  }
  const colorChecks = rows.map(r => checkColor(r.colorName));
  const colorPending = colorChecks.find(c => c.state === 'typo' || c.state === 'new') ?? null;
  const colorPendingMsg =
    colorPending?.state === 'typo'
      ? `Confira a cor: você quis dizer ${colorPending.name}?`
      : 'Confirme se é uma cor nova ou escolha uma das cores da loja.';
  // Nome final gravado: o da loja quando é a mesma cor, senão padronizado.
  function finalColorName(colorName: string): string {
    const c = checkColor(colorName);
    return c.state === 'existing' ? c.name : formatColorName(colorName);
  }

  return {
    storeColors,
    setStoreColors,
    keptTypos,
    setKeptTypos,
    confirmedNew,
    setConfirmedNew,
    initialColorKeys,
    paletteNames,
    checkColor,
    colorChecks,
    colorPending,
    colorPendingMsg,
    finalColorName,
  };
}

export type ColorCheckState = ReturnType<typeof useColorCheck>;
