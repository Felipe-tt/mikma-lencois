'use client';

import { useEffect, useRef, useState } from 'react';
import { SNOW_BURST_EVENT } from '@/lib/christmasBurst';

/**
 * Neve do modo natalino: um canvas fixo por cima da página, que não pega
 * clique nem toque. Leve de propósito:
 * - começa depois que a página carregou (não atrasa a primeira tela);
 * - para quando a aba fica em segundo plano;
 * - quem pede menos movimento no sistema não vê neve caindo;
 * - o cliente desliga no rodapé (fica guardado no navegador).
 * Os flocos desviam do dedo ou do mouse, e `snowBurst(x, y)`
 * (lib/christmasBurst.ts) solta uma rajada a partir de um ponto.
 * A neve está "no ar da página": rolar a página leva os flocos junto
 * (antes ficavam parados na tela, como se a neve seguisse quem rola), e a
 * parte nova da página que aparece já chega com neve caindo.
 */

const OFF_KEY = 'mikma-neve';
const TOGGLE_EVENT = 'mikma:neve-chave';

function readOff(): boolean {
  try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}

/** Liga e desliga a neve neste navegador. */
export function useSnowSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    // Valor guardado só existe no navegador: lido depois de montar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOn(!readOff());
    const sync = () => setOn(!readOff());
    window.addEventListener(TOGGLE_EVENT, sync);
    return () => window.removeEventListener(TOGGLE_EVENT, sync);
  }, []);
  const set = (next: boolean) => {
    try { if (next) localStorage.removeItem(OFF_KEY); else localStorage.setItem(OFF_KEY, '1'); } catch { /* sem storage: só nesta visita */ }
    setOn(next);
    window.dispatchEvent(new Event(TOGGLE_EVENT));
  };
  return [on, set];
}

interface Flake {
  x: number; y: number; r: number; vy: number; vx: number;
  phase: number; sway: number; alpha: number; crystal: boolean; spin: number; angle: number;
  life?: number;
}

/** Floco desenhado uma vez num canvas pequeno e reaproveitado (drawImage é barato). */
function sprite(crystal: boolean): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const mid = size / 2;
  if (crystal) {
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineCap = 'round';
    g.shadowColor = 'rgba(110,125,150,0.45)';
    g.shadowBlur = 3;
    g.lineWidth = 3.2;
    for (let i = 0; i < 6; i++) {
      g.save();
      g.translate(mid, mid);
      g.rotate((Math.PI / 3) * i);
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(0, -26);
      g.moveTo(0, -14); g.lineTo(-7, -21);
      g.moveTo(0, -14); g.lineTo(7, -21);
      g.stroke();
      g.restore();
    }
  } else {
    const grad = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.8, 'rgba(200,210,228,0.45)');
    grad.addColorStop(1, 'rgba(200,210,228,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(mid, mid, mid, 0, Math.PI * 2); g.fill();
  }
  return c;
}

export function Snowfall() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on] = useSnowSetting();

  useEffect(() => {
    if (!on) return;
    const canvas = ref.current;
    if (!canvas) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduce.matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dot = sprite(false);
    const crystal = sprite(true);
    let w = 0, h = 0, dpr = 1;
    let flakes: Flake[] = [];
    let raf = 0;
    let last = 0;
    let started = false;
    let scrollY = window.scrollY;
    const pointer = { x: -9999, y: -9999 };

    const make = (top: boolean): Flake => {
      const isCrystal = Math.random() < 0.1;
      const r = isCrystal ? 4 + Math.random() * 5 : 1 + Math.random() * 2.2;
      return {
        x: Math.random() * w,
        y: top ? -20 - Math.random() * h * 0.3 : Math.random() * h,
        r,
        vy: 18 + r * 7 + Math.random() * 14,
        vx: 0,
        phase: Math.random() * Math.PI * 2,
        sway: 8 + Math.random() * 18,
        alpha: 0.35 + Math.random() * 0.4,
        crystal: isCrystal,
        spin: (Math.random() - 0.5) * 0.8,
        angle: Math.random() * Math.PI,
      };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Celular com menos flocos: a tela é menor e a bateria agradece.
      const target = Math.round(Math.min(w < 640 ? 28 : 65, (w * h) / 18_000));
      if (flakes.length < target) for (let i = flakes.length; i < target; i++) flakes.push(make(false));
      else flakes = flakes.slice(0, target);
    };

    const frame = (t: number) => {
      const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016);
      last = t;
      ctx.clearRect(0, 0, w, h);
      // Quanto a página rolou desde o último quadro: os flocos vão junto.
      const now = window.scrollY;
      const scrolled = now - scrollY;
      scrollY = now;
      if (Math.abs(scrolled) > h) {
        // Pulo grande (âncora, "voltar ao topo"): neve nova espalhada pela tela.
        for (const f of flakes) if (f.life === undefined) Object.assign(f, make(false));
      } else if (scrolled) {
        for (const f of flakes) {
          f.y -= scrolled;
          // Saiu pela borda por causa da rolagem: volta na parte da página
          // que acabou de aparecer do outro lado, já no meio da queda.
          if (f.life !== undefined) continue;
          if (f.y < -30) { f.y += h + 30 + Math.random() * 20; f.x = Math.random() * w; }
          else if (f.y > h + 30) { f.y -= h + 30 + Math.random() * 20; f.x = Math.random() * w; }
        }
      }
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        f.phase += dt * 1.3;
        // Desvia do ponteiro: empurra para os lados com força que cai com a distância.
        const dx = f.x - pointer.x, dy = f.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 12_000) f.vx += (dx / Math.sqrt(d2 + 1)) * 260 * dt;
        f.vx *= 0.94;
        f.x += (Math.sin(f.phase) * f.sway + f.vx) * dt;
        f.y += f.vy * dt;
        f.angle += f.spin * dt;
        if (f.life !== undefined) {
          f.life -= dt;
          if (f.life <= 0) { flakes.splice(i, 1); continue; }
        }
        if (f.y > h + 20 || f.x < -40 || f.x > w + 40) {
          if (f.life !== undefined) { flakes.splice(i, 1); continue; }
          Object.assign(f, make(true));
        }
        const size = f.r * 2;
        ctx.globalAlpha = f.life !== undefined ? Math.min(f.alpha, f.life) : f.alpha;
        if (f.crystal) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.drawImage(crystal, -size, -size, size * 2, size * 2);
          ctx.restore();
        } else {
          ctx.drawImage(dot, f.x - size, f.y - size, size * 2, size * 2);
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };

    const play = () => {
      if (!started || document.hidden || raf) return;
      last = 0;
      scrollY = window.scrollY;
      raf = requestAnimationFrame(frame);
    };
    const pause = () => { cancelAnimationFrame(raf); raf = 0; };
    const onVisibility = () => (document.hidden ? pause() : play());
    const onMove = (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY; };
    const onLeave = () => { pointer.x = pointer.y = -9999; };
    const onBurst = (e: Event) => {
      const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 60 + Math.random() * 160;
        const f = make(false);
        Object.assign(f, { x, y, vx: Math.cos(a) * speed, vy: 30 + Math.abs(Math.sin(a)) * speed * 0.6, life: 2.5 + Math.random() * 1.5 });
        flakes.push(f);
      }
    };
    const onReduce = () => { if (reduce.matches) { pause(); ctx.clearRect(0, 0, w, h); } else play(); };

    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener(SNOW_BURST_EVENT, onBurst);
    reduce.addEventListener('change', onReduce);

    // Só depois da página pronta: a neve não disputa a primeira tela.
    const begin = () => { started = true; play(); };
    const hasIdle = typeof window.requestIdleCallback === 'function';
    const idle = hasIdle ? window.requestIdleCallback(begin, { timeout: 2500 }) : setTimeout(begin, 1200);

    return () => {
      pause();
      if (hasIdle) window.cancelIdleCallback(idle as number); else clearTimeout(idle);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener(SNOW_BURST_EVENT, onBurst);
      reduce.removeEventListener('change', onReduce);
      ctx.clearRect(0, 0, w, h);
    };
  }, [on]);

  if (!on) return null;
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[45] h-full w-full" />;
}

/** Botão do rodapé para ligar e desligar a neve. */
export function SnowToggle({ className = '' }: { className?: string }) {
  const [on, set] = useSnowSetting();
  return (
    <button type="button" onClick={() => set(!on)} aria-pressed={on} className={className}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5">
        <path d="M12 2v20M4.9 6.5l14.2 11M4.9 17.5l14.2-11M9 3.5 12 6l3-2.5M9 20.5 12 18l3 2.5" />
      </svg>
      {on ? 'Desligar a neve' : 'Ligar a neve'}
    </button>
  );
}
