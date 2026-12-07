'use client';

import { createContext, useContext } from 'react';

/**
 * Modo Natal ligado no painel, para as telas da loja que rodam no
 * navegador (carrinho, pedido). O layout da loja lê a configuração e
 * passa aqui; fora dele vale desligado.
 */
const ChristmasContext = createContext(false);

export function ChristmasProvider({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <ChristmasContext.Provider value={on}>{children}</ChristmasContext.Provider>;
}

export const useChristmas = () => useContext(ChristmasContext);
