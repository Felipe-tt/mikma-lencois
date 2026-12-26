'use client';
import { useEffect, useState } from 'react';

import { takeSaved } from '@/components/seller/product-form/savedNotice';
import { IconCheck } from '@/components/ui/Icon';

// Aviso que sobra na tela do celular depois de salvar, esconder ou apagar
// um produto: a lista pode estar rolada e o aviso do topo ficava fora da
// vista. A região fica sempre montada, para o leitor de tela anunciar.

export function useActionToast() {
  const [toast, setToast] = useState('');
  useEffect(() => {
    const saved = takeSaved();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage só existe depois de montar
    if (saved) setToast(saved);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  return { toast, setToast };
}

export function ActionToast({ msg }: { msg: string }) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+1rem)] right-4 left-4 z-50 flex justify-center"
    >
      {msg && (
        <p className="flex max-w-md items-center gap-2 rounded-2xl bg-ink px-4 py-3 text-[15px] leading-snug font-medium text-paper shadow-lg motion-safe:animate-fade-down sm:text-[13.5px]">
          <IconCheck size={16} strokeWidth={2.5} strokeLinecap="butt" strokeLinejoin="miter" className="shrink-0" />
          {msg}
        </p>
      )}
    </div>
  );
}
