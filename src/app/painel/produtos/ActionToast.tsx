'use client';
import { useEffect, useState } from 'react';

import { takeSaved } from '@/components/seller/product-form/savedNotice';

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
