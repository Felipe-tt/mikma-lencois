import { useEffect, useRef } from 'react';

import type { FormStatus } from './formStatus';

interface PassoState {
  cadastroPasso?: number;
  cadastroId?: string;
}

/**
 * Botão "voltar" do celular dentro do passo a passo do produto novo.
 *
 * Antes o voltar do Android saía do cadastro inteiro (de volta para a lista)
 * no meio do passo 3. Agora cada passo vira uma entrada no histórico: voltar
 * leva ao passo anterior, como o botão Voltar da tela. A etapa na tela é a
 * fonte da verdade; o histórico só acompanha (sobe ao avançar, desce com
 * history.go quando a tela volta sozinha, por exemplo para mostrar um erro).
 */
export function useWizardHistory({
  isEdit,
  wizardStep,
  setWizardStep,
  created,
  setFieldError,
}: { isEdit: boolean } & Pick<FormStatus, 'wizardStep' | 'setWizardStep' | 'created' | 'setFieldError'>) {
  // Quantas entradas deste cadastro estão acima da entrada da página.
  const depth = useRef(0);
  // Identifica as entradas desta tela: as de uma visita anterior (voltar
  // depois de sair por outro menu) contam como a página, passo 1.
  const id = useRef('');
  // O history.go feito aqui também dispara popstate: esse não é do usuário.
  const selfGo = useRef(false);

  useEffect(() => {
    if (isEdit) return;
    id.current = Math.random().toString(36).slice(2);
    function onPop(e: PopStateEvent) {
      if (selfGo.current) {
        selfGo.current = false;
        return;
      }
      const s = (e.state ?? {}) as PassoState;
      const passo = s.cadastroId === id.current && s.cadastroPasso ? s.cadastroPasso : 1;
      depth.current = passo - 1;
      setFieldError(null);
      setWizardStep(passo);
      window.scrollTo({ top: 0 });
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isEdit, setWizardStep, setFieldError]);

  useEffect(() => {
    if (isEdit) return;
    // Na tela de "Produto publicado" o voltar sai do cadastro.
    const want = created ? 0 : wizardStep - 1;
    if (want > depth.current) {
      for (let d = depth.current + 1; d <= want; d++) {
        window.history.pushState({ cadastroPasso: d + 1, cadastroId: id.current } satisfies PassoState, '');
      }
      depth.current = want;
    } else if (want < depth.current) {
      const delta = want - depth.current;
      depth.current = want;
      selfGo.current = true;
      window.history.go(delta);
    }
  }, [isEdit, wizardStep, created]);
}
