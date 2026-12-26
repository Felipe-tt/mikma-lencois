'use client';
import { useEffect, useState } from 'react';

import { takeSaved } from '@/components/seller/product-form/savedNotice';
import { IconCheck } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';

// Aviso que fica à vista no celular depois de salvar, esconder ou apagar um
// produto: a lista pode estar rolada e o aviso do topo ficava fora da vista.

export function useActionToast() {
  const [toast, setToast] = useState('');
  useEffect(() => {
    const saved = takeSaved();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage só existe depois de montar
    if (saved) setToast(saved);
  }, []);
  return { toast, setToast };
}

export function ActionToast({ msg, onDone }: { msg: string; onDone: () => void }) {
  return (
    <Toast
      open={!!msg}
      duration={4000}
      onTimeout={onDone}
      resetKey={msg}
      className="above-panel-tabbar-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:max-w-sm"
    >
      {msg && (
        <div className="flex items-center gap-3 rounded-lg bg-ink px-5 py-3 text-[15px] leading-snug font-semibold text-paper shadow-lg sm:text-[13px]">
          <IconCheck size={14} className="shrink-0" />
          <span className="flex-1">{msg}</span>
        </div>
      )}
    </Toast>
  );
}
