'use client';
import { useRef } from 'react';

import { OnPathnameChange } from '@/components/ui/Pathname';

// Entrada suave a cada troca de rota. Usa a Web Animations API em vez de
// classe fixa com translate: qualquer transform que fica aplicado no
// wrapper vira o "containing block" dos elementos position: fixed da
// página (a barra de compra do celular, por exemplo, ia parar no fim do
// conteúdo em vez de ficar presa na tela). Aqui o transform só existe
// durante a animação e some quando ela termina.
//
// Entrada de painel da escala de movimento (globals.css): 240ms com
// --ease-enter, que chega desacelerando. Com movimento reduzido, só um
// fade curto, sem deslocamento (antes a página trocava sem sinal nenhum).
// A foto do produto continua com a View Transition própria (.morph); a
// troca da página inteira não usa View Transition porque ela congela
// toques e rolagem enquanto anima.
export function PageTransition({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  // Roda no layout effect da troca de rota: a página nova nunca aparece
  // por um frame e depois some pra animar.
  function animate() {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
      return;
    }
    el.animate(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  }

  return (
    <div ref={ref}>
      <OnPathnameChange onChange={animate} />
      {children}
    </div>
  );
}
