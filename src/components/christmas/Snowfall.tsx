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
 * Três camadas de profundidade (fundo pequeno e lento, frente maior e mais
 * rápida) e uma brisa que muda de lado; janela redimensionada espalha os
 * flocos pela tela nova. Os flocos desviam do dedo ou do mouse, e `snowBurst(x, y)`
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
  /** Profundidade de 0 (fundo) a 1 (perto): tamanho, velocidade e vento. */
  z: number;
  /** Giro do cristal em torno do próprio eixo (achata e volta, como caindo de verdade). */
  tumble: number;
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

    // Vento: brisa lenta que muda de lado e de força (soma de senos, sem
    // padrão visível). Perto sente mais que o fundo, e isso dá profundidade.
    let windT = Math.random() * 100;
    const windAt = (t: number) => 14 * Math.sin(t * 0.11) + 9 * Math.sin(t * 0.27 + 1.3) + 4 * Math.sin(t * 0.71 + 2.1);

    const make = (top: boolean): Flake => {
      // Três camadas: muito floco pequeno no fundo, poucos grandes na frente.
      const roll = Math.random();
      const z = roll < 0.55 ? Math.random() * 0.35 : roll < 0.9 ? 0.35 + Math.random() * 0.35 : 0.7 + Math.random() * 0.3;
      const isCrystal = z > 0.45 && Math.random() < 0.12;
      const r = isCrystal ? 3.5 + z * 5 + Math.random() * 1.5 : 0.6 + z * 2.6 + Math.random() * 0.6;
      return {
        // Nasce um pouco além das bordas: com vento, o lado de onde ele sopra não fica vazio.
        x: -60 + Math.random() * (w + 120),
        y: top ? -10 - Math.random() * 60 : Math.random() * h,
        r,
        vy: 14 + z * 46 + Math.random() * 10,
        vx: 0,
        phase: Math.random() * Math.PI * 2,
        sway: 4 + z * 16 + Math.random() * 8,
        alpha: 0.28 + z * 0.55 + Math.random() * 0.12,
        crystal: isCrystal,
        spin: (Math.random() - 0.5) * 0.9,
        angle: Math.random() * Math.PI,
        z,
        tumble: Math.random() * Math.PI * 2,
      };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const oldW = w, oldH = h;
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Janela mudou de tamanho: os flocos se espalham pela tela nova. Antes
      // ficavam onde estavam e a faixa nova (ao alargar) ficava sem neve.
      if (oldW && oldH) for (const f of flakes) { f.x = f.x * (w / oldW); f.y = f.y * (h / oldH); }
      // Densidade pela área da tela; celular com menos (bateria).
      const target = Math.round(Math.min(w < 640 ? 70 : 190, (w * h) / 7_000));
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
      windT += dt;
      const wind = windAt(windT);
      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        f.phase += dt * (0.8 + f.z);
        f.tumble += dt * (0.6 + Math.abs(f.spin) * 2);
        // Desvia do ponteiro: empurra para os lados com força que cai com a distância.
        const dx = f.x - pointer.x, dy = f.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 12_000) f.vx += (dx / Math.sqrt(d2 + 1)) * 260 * dt;
        f.vx *= 0.94;
        f.x += (Math.sin(f.phase) * f.sway + f.vx + wind * (0.35 + f.z)) * dt;
        // Rajada de lado também tira um pouco da queda, como na neve de verdade.
        f.y += (f.vy + Math.cos(f.phase * 0.7) * 4) * dt;
        f.angle += f.spin * dt;
        if (f.life !== undefined) {
          f.life -= dt;
          if (f.life <= 0) { flakes.splice(i, 1); continue; }
        }
        if (f.life === undefined) {
          // Saiu por um lado (vento): entra pelo outro na mesma altura.
          if (f.x < -60) f.x += w + 120;
          else if (f.x > w + 60) f.x -= w + 120;
        }
        if (f.y > h + 20 || (f.life !== undefined && (f.x < -60 || f.x > w + 60))) {
          if (f.life !== undefined) { flakes.splice(i, 1); continue; }
          Object.assign(f, make(true));
        }
        const size = f.r * 2;
        ctx.globalAlpha = f.life !== undefined ? Math.min(f.alpha, f.life) : f.alpha;
        if (f.crystal) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          // Gira no próprio eixo: o cristal achata e volta enquanto cai.
          ctx.scale(0.35 + 0.65 * Math.abs(Math.cos(f.tumble)), 1);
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
