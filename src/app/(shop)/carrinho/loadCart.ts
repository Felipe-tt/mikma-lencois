/**
 * O carrinho completo, com o SDK do banco. Fica num arquivo à parte para o
 * cabeçalho adiantar o download de quem tem item na sacola.
 */
export const loadCart = () => import('./CartOpen').then(m => m.CartOpen);
