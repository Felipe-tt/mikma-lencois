'use client';

import { useEffect, useRef } from 'react';

import { MERCHANT_ID } from '@/components/order/GoogleReviewsOptIn';

/**
 * Selo oficial do Google Avaliações do Consumidor (a loja está no programa
 * pelo Merchant Center): o próprio Google desenha o selo, com a nota da loja.
 * O script do Google só carrega quando o rodapé chega perto da tela, para
 * não pesar na abertura da página.
 */
export function GoogleReviewsBadge() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const render = () =>
      window.gapi?.load('ratingbadge', () => {
        if (el.childElementCount === 0) {
          window.gapi?.ratingbadge?.render(el, { merchant_id: MERCHANT_ID, position: 'INLINE' });
        }
      });
    const io = new IntersectionObserver(
      entries => {
        if (!entries.some(e => e.isIntersecting)) return;
        io.disconnect();
        if (window.gapi) {
          render();
          return;
        }
        window.renderBadge = render;
        const s = document.createElement('script');
        s.src = 'https://apis.google.com/js/platform.js?onload=renderBadge';
        s.async = true;
        document.head.appendChild(s);
      },
      { rootMargin: '400px' },
    );
    // Vazio, o selo fica escondido (sem espaço sobrando no rodapé): observa a
    // faixa em volta, que está sempre na tela.
    io.observe(el.parentElement ?? el);
    return () => io.disconnect();
  }, []);

  return <div ref={ref} className="empty:hidden" />;
}
