import dynamic from 'next/dynamic';

// Carregados só quando abertos de verdade — DefaultWeightsModal e DuplicateProductModal não são usados na maioria
// das visitas à tela (a maior parte dos cadastros nem chega a abrir
// esses popups). Em celular Android de entrada, cada KB de JS executado
// no carregamento inicial conta; adiar isso pra quando a pessoa realmente
// clica deixa a tela principal do cadastro pronta mais rápido.
export const DefaultWeightsModal = dynamic(() => import('../DefaultWeightsModal').then(m => m.DefaultWeightsModal), {
  ssr: false,
});
export const DuplicateProductModal = dynamic(
  () => import('../DuplicateProductModal').then(m => m.DuplicateProductModal),
  {
    ssr: false,
  },
);
