import type { Metadata } from 'next';

import { NotFoundBody, NotFoundMoon } from '@/components/NotFoundBody';

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false, follow: true },
};

// Produto ou pedido que não existe, dentro da loja: o header, o rodapé e o
// <main> são os da loja, e a altura é a de uma página, não a da tela inteira.
export default function ShopNotFound() {
  return (
    <div className="bg-paper relative flex min-h-[70vh] flex-col overflow-hidden">
      <NotFoundMoon />
      <div className="relative z-10 flex flex-1 animate-fade-up flex-col items-center justify-center px-6 py-16 text-center">
        <NotFoundBody />
      </div>
    </div>
  );
}
