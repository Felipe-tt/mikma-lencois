'use client';

import dynamic from 'next/dynamic';

import { useAuth } from '@/components/providers/AuthContext';
import { CartSkeleton } from '@/components/ui/Skeleton';
import { visitanteConhecido } from '@/lib/auth/semConta.client';

import { EmptyCartBody } from './EmptyCartBody';
import { loadCart } from './loadCart';

const CartOpen = dynamic(loadCart, { ssr: false, loading: () => <CartSkeleton /> });

// Página aberta direto (link, recarregar) por quem pode ter conta: o carrinho
// baixa junto com o login, sem esperar a tela montar. Na pré-carga do link
// este arquivo também roda, em outra página: ali não baixa nada.
if (typeof window !== 'undefined' && window.location.pathname === '/carrinho' && !visitanteConhecido()) {
  void loadCart().catch(() => {});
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
