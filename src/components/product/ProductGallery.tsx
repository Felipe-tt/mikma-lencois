'use client';
import Image from 'next/image';
import { useEffect, useRef, useState, ViewTransition } from 'react';

import 'photoswipe/style.css';
import { IconChevronLeft, IconChevronRight } from '@/components/ui/Icon';

import { buildLightbox } from './galleryLightbox';

// productId: liga a foto grande à foto do cartão do produto (transição).
interface Props {
  images: string[];
  name: string;
  tag?: string;
  productId?: string;
}

export function ProductGallery({ images, name, tag, productId }: Props) {
  const [active, setActive] = useState(0);
  // Troca de foto sem piscar: a foto nova entra por cima da que está na
  // tela, só depois de carregada (antes o src mudava e, no 3G, ficava um
  // instante o fundo vazio). As fotos já vistas continuam montadas, então
  // voltar a uma delas é na hora. `shown` é a que está visível agora.
  const [mounted, setMounted] = useState<number[]>([0]);
  // A primeira já vem pronta do servidor (e o onLoad dela pode ter
  // acontecido antes da hidratação).
  const [loaded, setLoaded] = useState<number[]>([0]);
  const [shown, setShown] = useState(0);
  // Lado de onde a foto nova vem (seta, arrasto ou miniatura à frente/atrás).
  const [dir, setDir] = useState<1 | -1>(1);
  const activeRef = useRef(0);
  const layerRefs = useRef<Array<HTMLDivElement | null>>([]);

  function goTo(i: number, d?: 1 | -1) {
    if (i === activeRef.current) return;
    setDir(d ?? (i > activeRef.current ? 1 : -1));
    activeRef.current = i;
    setActive(i);
    setMounted(m => (m.includes(i) ? m : [...m, i]));
    if (loaded.includes(i)) setShown(i);
  }

  function onLayerLoad(i: number) {
    setLoaded(l => (l.includes(i) ? l : [...l, i]));
    if (i === activeRef.current) setShown(i);
    // Já deixa a próxima foto a caminho: o primeiro arrasto não espera a rede.
    if (images.length > 1) {
      const n = (i + 1) % images.length;
      setMounted(m => (m.includes(n) ? m : [...m, n]));
    }
  }
  const lightboxRef = useRef<import('photoswipe/lightbox').default | null>(null);
  const dimsRef = useRef<Record<string, { w: number; h: number }>>({});

  // O visualizador é montado uma vez: lê o goTo atual por aqui.
  const goToRef = useRef(goTo);
  useEffect(() => {
    goToRef.current = goTo;
  });

  // Descobre a dimensão real de cada foto em segundo plano (só um <img> na
  // memória, não vai pra tela), o PhotoSwipe usa isso pra calcular até
  // onde dá pra ampliar e não deixar a foto "vazando" da tela. Só depois
  // que a página terminou de carregar: são as fotos originais, e no 4G
  // elas disputavam a banda com a foto principal (LCP).
  useEffect(() => {
    const probe = () =>
      images.forEach(src => {
        if (dimsRef.current[src]) return;
        const img = new window.Image();
        img.onload = () => {
          dimsRef.current[src] = { w: img.naturalWidth, h: img.naturalHeight };
        };
        img.src = src;
      });
    let timer = 0;
    const start = () => {
      timer = window.setTimeout(probe, 500);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      window.removeEventListener('load', start);
      clearTimeout(timer);
    };
  }, [images]);

  // PhotoSwipe só existe no navegador (mexe com DOM/touch direto), import
  // dinâmico dentro do useEffect garante que nunca roda no servidor.
  useEffect(() => {
    if (images.length === 0) return;
    let disposed = false;

    (async () => {
      const { default: PhotoSwipeLightbox } = await import('photoswipe/lightbox');
      if (disposed) return;

      const lightbox = buildLightbox(PhotoSwipeLightbox, {
        images,
        name,
        dims: dimsRef.current,
        activeRef,
        layerRefs,
        goToRef,
      });

      lightbox.init();
      lightboxRef.current = lightbox;
    })();

    return () => {
      disposed = true;
      lightboxRef.current?.destroy();
      lightboxRef.current = null;
    };
  }, [images, name]);

  function openAt(index: number) {
    lightboxRef.current?.loadAndOpen(index);
  }

  // A miniatura acompanha a foto: trocando pelo arrasto, pelas setas ou
  // dentro do visualizador, a da foto atual rola para dentro da faixa
  // (antes, da 6ª foto em diante, a marcada ficava escondida fora dela).
  // Só a faixa rola, a página fica parada.
  const railRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const box of [railRef.current, stripRef.current]) {
      const btn = box?.children[active] as HTMLElement | undefined;
      if (!box || !btn || box.offsetParent === null) continue;
      const vertical = box === railRef.current;
      // A faixa é relative: a posição da miniatura conta a partir dela.
      const start = vertical ? btn.offsetTop : btn.offsetLeft;
      const size = vertical ? btn.offsetHeight : btn.offsetWidth;
      const view = vertical ? box.clientHeight : box.clientWidth;
      const pos = vertical ? box.scrollTop : box.scrollLeft;
      // Folga de meia miniatura: dá para ver que tem mais do lado.
      const pad = size / 2;
      let to = pos;
      if (start - pad < pos) to = start - pad;
      else if (start + size + pad > pos + view) to = start + size + pad - view;
      if (to === pos) continue;
      box.scrollTo({ [vertical ? 'top' : 'left']: Math.max(0, to), behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [active]);

  const hasImages = images.length > 0;
  const prev = () => goTo((active - 1 + images.length) % images.length, -1);
  const next = () => goTo((active + 1) % images.length, 1);

  // Swipe no celular: arrastar a foto pro lado troca de foto (antes só
  // dava pelas setinhas). Um arrasto não conta como toque pra ampliar.
  const swipe = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType !== 'touch' || images.length < 2) return;
    swipe.current = { x: e.clientX, y: e.clientY, moved: false };
  }
  function onPointerUp(e: React.PointerEvent) {
    const start = swipe.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      start.moved = true;
      if (dx < 0) next();
      else prev();
    }
  }
  function onZoomClick() {
    if (swipe.current?.moved) {
      swipe.current = null;
      return;
    }
    swipe.current = null;
    if (hasImages) openAt(active);
  }

  return (
    <div className="flex gap-3 sm:gap-4">
      {/* Trilha de miniaturas, desktop */}
      {images.length > 1 && (
        <div
          ref={railRef}
          className="relative -m-1 scrollbar-none hidden max-h-[600px] w-[72px] shrink-0 flex-col gap-2.5 overflow-y-auto p-1 lg:flex"
        >
          {images.slice(0, 10).map((img, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goTo(i)}
              className={`relative aspect-[4/5] shrink-0 overflow-hidden rounded-xl bg-warm transition-[opacity,box-shadow,scale] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.96] ${
                active === i
                  ? 'opacity-100 ring-1 ring-ink ring-offset-2 ring-offset-paper'
                  : 'opacity-55 hover:opacity-100'
              }`}
              aria-label={`Ver foto ${i + 1}`}
              aria-current={active === i ? 'true' : undefined}
            >
              <Image src={img} alt="" fill sizes="64px" className="object-cover" />
            </button>
          ))}
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {/* Mesmo nome da foto do cartão (ProductCard): a foto do cartão cresce
            até aqui ao abrir o produto. Só com productId, para não colidir. */}
        <ViewTransition name={productId ? `produto-${productId}` : undefined} share="morph" default="none">
          <div
            className={`sd-zoom-scope group relative aspect-[4/5] [transform:translateZ(0)] touch-pan-y overflow-hidden rounded-2xl bg-warm select-none ${hasImages ? 'cursor-zoom-in' : ''}`}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              swipe.current = null;
            }}
          >
            {hasImages && (
              // Botão cobrindo a foto: ampliar também pelo teclado (antes era
              // só onClick numa div, inacessível sem mouse).
              <button
                type="button"
                onClick={onZoomClick}
                // Setas do teclado trocam a foto, como no visualizador.
                onKeyDown={e => {
                  if (images.length < 2) return;
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    next();
                  }
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    prev();
                  }
                }}
                aria-label={`Ampliar foto ${active + 1} de ${images.length}`}
                className="absolute inset-0 z-[1] cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-4"
              />
            )}
            {hasImages ? (
              <div className="absolute inset-0">
                {/* Zoom no tecido enquanto a foto sai da tela (CSS .sd-zoom). */}
                <div className="sd-zoom relative h-full w-full">
                  {mounted.map(i => {
                    const on = i === shown;
                    return (
                      // Entrando: por cima, fade e 12px vindo do lado da troca
                      // (só opacity e transform). Saindo: fica parada embaixo e
                      // some de uma vez quando a nova já cobriu (delay), sem
                      // o "vão" de duas fotos meio transparentes. Movimento
                      // reduzido: só o fade.
                      <div
                        key={i}
                        ref={el => {
                          layerRefs.current[i] = el;
                        }}
                        aria-hidden={on ? undefined : true}
                        className={`absolute inset-0 motion-reduce:translate-x-0 ${
                          on
                            ? 'z-[1] translate-x-0 opacity-100 transition-[opacity,translate] duration-[240ms] ease-out'
                            : `opacity-0 transition-[opacity,translate] delay-[240ms] duration-0 ${dir === 1 ? 'translate-x-3' : '-translate-x-3'}`
                        }`}
                      >
                        <Image
                          src={images[i]}
                          alt={on ? `${name}, foto ${i + 1}` : ''}
                          fill
                          // Só a primeira é a foto principal (LCP); as outras
                          // carregam quando a pessoa pede ou logo antes.
                          priority={i === 0}
                          fetchPriority={i === 0 ? 'high' : 'low'}
                          loading={i === 0 ? undefined : 'eager'}
                          onLoad={() => onLayerLoad(i)}
                          // Foto que falhou não pode prender a anterior na tela.
                          onError={() => onLayerLoad(i)}
                          sizes="(max-width: 1024px) 100vw, (max-width: 1999px) 45vw, 900px"
                          className="object-cover transition-transform duration-[900ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:scale-[1.03]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center">
                <span className="font-display text-6xl text-faint select-none">M</span>
              </div>
            )}

            {tag && (
              <span className="pointer-events-none absolute top-4 left-4 rounded-full bg-ink px-2.5 py-1 text-[12px] leading-4 font-semibold text-paper">
                {tag}
              </span>
            )}

            {images.length > 1 && (
              <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 lg:hidden">
                {images.slice(0, 8).map((_, i) => (
                  // Tamanho fixo: antes a largura animava (pulava o layout dos
                  // vizinhos). Agora só cor e escala.
                  <div
                    key={i}
                    className={`h-1.5 w-1.5 rounded-full transition-[background-color,scale] duration-200 ease-out ${i === active ? 'scale-[1.35] bg-ink' : 'bg-ink/30'}`}
                  />
                ))}
              </div>
            )}

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  className="absolute top-1/2 left-2 z-[2] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-paper/85 text-ink/70 backdrop-blur-sm transition-transform duration-150 active:scale-90 lg:hidden"
                  onClick={prev}
                  aria-label="Foto anterior"
                >
                  <IconChevronLeft size={14} strokeWidth={2} strokeLinejoin="miter" />
                </button>
                <button
                  type="button"
                  className="absolute top-1/2 right-2 z-[2] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-paper/85 text-ink/70 backdrop-blur-sm transition-transform duration-150 active:scale-90 lg:hidden"
                  onClick={next}
                  aria-label="Próxima foto"
                >
                  <IconChevronRight size={14} strokeWidth={2} strokeLinejoin="miter" />
                </button>
              </>
            )}

            {hasImages && (
              <div className="pointer-events-none absolute right-3 bottom-3 flex h-8 w-8 items-center justify-center rounded-full bg-ink/70 text-[10px] font-medium text-paper backdrop-blur-sm sm:h-auto sm:w-auto sm:gap-1.5 sm:px-2.5 sm:py-1.5">
                <svg
                  aria-hidden="true"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                  <line x1="11" y1="8" x2="11" y2="14" />
                  <line x1="8" y1="11" x2="14" y2="11" />
                </svg>
                <span className="hidden sm:inline">Ampliar</span>
              </div>
            )}
          </div>
        </ViewTransition>

        {images.length > 1 && (
          <div ref={stripRef} className="relative -m-1 scrollbar-none flex gap-2.5 overflow-x-auto p-1 lg:hidden">
            {images.slice(0, 10).map((img, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goTo(i)}
                className={`relative aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-lg bg-warm transition-[opacity,box-shadow,scale] duration-200 active:scale-[0.96] ${
                  active === i ? 'opacity-100 ring-1 ring-ink ring-offset-2 ring-offset-paper' : 'opacity-55'
                }`}
                aria-label={`Ver foto ${i + 1}`}
                aria-current={active === i ? 'true' : undefined}
              >
                <Image src={img} alt="" fill sizes="56px" className="object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
