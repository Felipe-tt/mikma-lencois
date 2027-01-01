import type PhotoSwipeLightbox from 'photoswipe/lightbox';
import type { RefObject } from 'react';

// Tamanho usado como "fallback" pra abrir na hora, sem esperar carregar as
// dimensões reais da imagem. Assim que a imagem real carrega, o PhotoSwipe
// já reajusta sozinho, na prática o usuário nunca percebe.
/** Largura em que o painel grava as fotos dos produtos. */
export const PHOTO_WIDTH = 1600;
const FALLBACK_SIZE = { w: PHOTO_WIDTH, h: PHOTO_WIDTH };

/** Medida de cada foto. `guess`: só a proporção é certa, falta ver a original. */
export type PhotoDims = Record<string, { w: number; h: number; guess?: boolean }>;

interface LightboxDeps {
  images: string[];
  name: string;
  /** Medidas reais já descobertas de cada foto (preenchido aos poucos). */
  dims: PhotoDims;
  activeRef: RefObject<number>;
  layerRefs: RefObject<Array<HTMLDivElement | null>>;
  goToRef: RefObject<(i: number) => void>;
}

// Visualizador de fotos (PhotoSwipe) com o visual da loja, ligado à galeria
// da página. Ainda não iniciado: quem chama faz o init().
export function buildLightbox(
  Lightbox: typeof PhotoSwipeLightbox,
  { images, name, dims: known, activeRef, layerRefs, goToRef }: LightboxDeps,
) {
  const icon = (d: string) =>
    `<svg aria-hidden="true" class="pswp__icn" viewBox="0 0 24 24" width="22" height="22"><path d="${d}" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const lightbox = new Lightbox({
    pswpModule: () => import('photoswipe'),
    dataSource: images.map(src => {
      const dims = known[src];
      // thumbCropped: a foto da página é recortada (4:5, object-cover);
      // o zoom de abrir e fechar parte do recorte, sem "pular".
      return {
        src,
        width: dims?.w ?? FALLBACK_SIZE.w,
        height: dims?.h ?? FALLBACK_SIZE.h,
        alt: name,
        thumbCropped: true,
      };
    }),
    // Visual da loja (fundo claro, botões redondos, nome do produto e
    // miniaturas) no lugar do tema padrão preto do PhotoSwipe, que
    // parecia genérico. Estilos em globals.css (.mk-pswp).
    mainClass: 'mk-pswp',
    // Opaco: com 0.96 o cabeçalho e a barra de compra da página apareciam
    // por trás da foto, poluindo a visualização.
    bgOpacity: 1,
    showHideAnimationType: 'zoom',
    zoomAnimationDuration: 250,
    wheelToZoom: true,
    // Sem a lupa e o contador "1 / 3": ampliar é tocar/clicar na foto,
    // e a posição aparece nos pontinhos/miniaturas.
    zoom: false,
    counter: false,
    closeTitle: 'Fechar',
    arrowPrevTitle: 'Foto anterior',
    arrowNextTitle: 'Próxima foto',
    closeSVG: icon('M6 6l12 12M18 6L6 18'),
    arrowPrevSVG: icon('M15 5l-7 7 7 7'),
    // A biblioteca espelha o ícone da seta seguinte: mesmo desenho da anterior.
    arrowNextSVG: icon('M15 5l-7 7 7 7'),
    errorMsg: 'Não foi possível carregar esta foto.',
    // Espaço para o topo (nome e fechar) e a base (pontinhos/miniaturas).
    paddingFn: viewport =>
      viewport.x >= 1024
        ? { top: 76, bottom: images.length > 1 ? 104 : 32, left: 88, right: 88 }
        : { top: 64, bottom: images.length > 1 ? 44 : 16, left: 0, right: 0 },
  });

  lightbox.on('uiRegister', () => {
    const pswp = lightbox.pswp;
    if (!pswp) return;
    // Nome do produto e posição ("2 de 3") no topo.
    pswp.ui?.registerElement({
      name: 'mk-title',
      appendTo: 'bar',
      order: 5,
      onInit: (el, p) => {
        el.className = 'mk-pswp-title';
        const update = () => {
          el.innerHTML = '';
          const t = document.createElement('span');
          t.className = 'mk-pswp-name';
          t.textContent = name;
          el.appendChild(t);
          if (p.getNumItems() > 1) {
            const c = document.createElement('span');
            c.className = 'mk-pswp-count';
            c.textContent = `${p.currIndex + 1} de ${p.getNumItems()}`;
            el.appendChild(c);
          }
        };
        p.on('change', update);
        update();
      },
    });
    if (images.length < 2) return;
    // Celular: pontinhos. Computador: miniaturas clicáveis.
    pswp.ui?.registerElement({
      name: 'mk-thumbs',
      appendTo: 'root',
      onInit: (el, p) => {
        el.className = 'mk-pswp-thumbs';
        const btns = images.map((src, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mk-pswp-thumb';
          b.setAttribute('aria-label', `Ver foto ${i + 1}`);
          const img = document.createElement('img');
          img.src = src;
          img.alt = '';
          img.loading = 'lazy';
          b.appendChild(img);
          b.addEventListener('click', () => p.goTo(i));
          el.appendChild(b);
          return b;
        });
        const update = () =>
          btns.forEach((b, i) => {
            const on = i === p.currIndex;
            b.classList.toggle('is-active', on);
            if (on) b.setAttribute('aria-current', 'true');
            else b.removeAttribute('aria-current');
          });
        p.on('change', update);
        update();
      },
    });
  });

  // Mantém a foto ativa da página sincronizada com a que tá aberta no
  // visualizador, se o usuário navegar lá dentro e fechar, a miniatura
  // certa continua selecionada por trás.
  lightbox.on('change', () => {
    const idx = lightbox.pswp?.currIndex;
    if (typeof idx === 'number') goToRef.current(idx);
  });
  // A foto abre crescendo a partir dela mesma na página (e fecha
  // voltando para lá), em vez de surgir do nada no meio da tela. Com
  // movimento reduzido o próprio PhotoSwipe desliga a animação.
  lightbox.addFilter(
    'thumbEl',
    (thumbEl, _data, index) =>
      (index === activeRef.current ? (layerRefs.current[index] ?? thumbEl) : thumbEl) as HTMLElement,
  );

  // As medidas reais são lidas na hora de abrir, não quando o
  // visualizador foi montado: antes a foto ainda não tinha carregado,
  // ficava o tamanho quadrado de reserva e a imagem abria achatada.
  lightbox.addFilter('itemData', itemData => {
    const dims = known[itemData.src ?? ''];
    return dims ? { ...itemData, width: dims.w, height: dims.h } : itemData;
  });
  // Se ainda assim abriu com a reserva, corrige assim que a foto chega.
  lightbox.on('loadComplete', ({ content, slide }) => {
    const img = content.element as HTMLImageElement | undefined;
    const src = content.data.src;
    if (!img?.naturalWidth || !src) return;
    const before = known[src];
    if (before && !before.guess) return;
    known[src] = { w: img.naturalWidth, h: img.naturalHeight };
    // Mesma medida: nada a corrigir (diferença de 1px é só arredondamento).
    if (before?.w === img.naturalWidth && Math.abs(before.h - img.naturalHeight) <= 1) return;
    lightbox.pswp?.refreshSlideContent(slide.index);
  });
  return lightbox;
}
