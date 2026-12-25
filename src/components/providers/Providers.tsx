'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

import { ChunkErrorReload } from '@/components/ChunkErrorReload';
import { AuthProvider } from '@/components/providers/AuthContext';
import { AuthModalProvider, useAuthModal } from '@/components/providers/AuthModalContext';
import { NavigationProvider } from '@/components/providers/NavigationContext';
import { WishlistProvider } from '@/lib/hooks/useWishlist';

// ssr: false garante que esses hosts nunca rodem no servidor.
// createPortal / listeners de DOM dependem de document, não existe no
// SSR, causaria hydration mismatch (React error #418) se carregado normalmente.
const ConfirmDialogHost = dynamic(() => import('@/components/ui/ConfirmDialog').then(m => m.ConfirmDialogHost), {
  ssr: false,
});
const SecondFactorPromptHost = dynamic(
  () => import('@/components/auth/SecondFactorPrompt').then(m => m.SecondFactorPromptHost),
  { ssr: false },
);
const AuthModal = dynamic(() => import('@/components/auth/AuthModal').then(m => m.AuthModal), { ssr: false });

// O chunk do modal de login (validação de cadastro, libphonenumber, corretor
// de e-mail) era baixado em toda página, mesmo sem ninguém abrir o modal.
// Agora só carrega na primeira abertura e fica montado depois disso (pra
// preservar o estado e o poll do desafio por e-mail).
function AuthModalOnDemand() {
  const { isOpen } = useAuthModal();
  const [everOpened, setEverOpened] = useState(false);
  if (isOpen && !everOpened) setEverOpened(true);
  return everOpened ? <AuthModal /> : null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AuthModalProvider>
        <WishlistProvider>
          <NavigationProvider>
            {children}
            <ChunkErrorReload />
            <ConfirmDialogHost />
            <SecondFactorPromptHost />
            <AuthModalOnDemand />
          </NavigationProvider>
        </WishlistProvider>
      </AuthModalProvider>
    </AuthProvider>
  );
}
