'use client';

import dynamic from 'next/dynamic';

import { useAuth } from '@/components/providers/AuthContext';
import { CartSkeleton } from '@/components/ui/Skeleton';
import { ninguemEntrou } from '@/lib/auth/semConta.client';

import { EmptyCartBody } from './EmptyCartBody';
import { loadCart } from './loadCart';

const CartOpen = dynamic(loadCart, { ssr: false, loading: () => <CartSkeleton /> });

// Endereço aberto direto (link, recarregar) num navegador com conta: o
// carrinho baixa junto com o login, sem esperar a tela montar. Vindo de outra
// página do site não precisa: ali já se sabe quem é a pessoa.
function openedHere(): boolean {
  const [nav] = performance.getEntriesByType('navigation');
  return !!nav && new URL(nav.name).pathname === '/carrinho';
}
if (typeof window !== 'undefined' && openedHere()) {
  void ninguemEntrou()
    .then(empty => (empty ? null : loadCart()))
    .catch(() => {});
}

/**
 * Visitante não tem carrinho salvo: vê o vazio na hora. Antes a sacola vazia
 * baixava o carrinho inteiro e o SDK do banco só para dizer isso (4 s com a
 * internet lenta).
 */
export default function CartPage() {
  const { buyer, loading } = useAuth();

  if (loading) return <CartSkeleton />;
  return buyer ? <CartOpen /> : <EmptyCartBody guestLogin />;
}
