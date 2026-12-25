import { useEffect, useRef } from 'react';

import type { FormStatus } from './formStatus';
import type { ProductSubmit } from './productSubmit';

// Ctrl/Cmd+Enter salva de qualquer lugar da tela.
export function useSubmitShortcut({ saving, handleSubmit }: FormStatus & ProductSubmit) {
  // Atalho Ctrl/Cmd+Enter salva de qualquer lugar da tela — evita ter que
  // rolar até o fim depois de preencher tudo.
  const handleSubmitRef = useRef(handleSubmit);
  // eslint-disable-next-line react-hooks/refs -- o atalho chama sempre o handleSubmit desta renderização
  handleSubmitRef.current = handleSubmit;
  const canSubmitRef = useRef(true);
  // eslint-disable-next-line react-hooks/refs -- idem, para saber se já está salvando
  canSubmitRef.current = !saving;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmitRef.current) {
        e.preventDefault();
        handleSubmitRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  return { handleSubmitRef, canSubmitRef };
}
