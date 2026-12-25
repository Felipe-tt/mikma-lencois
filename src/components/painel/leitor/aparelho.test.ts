import { describe, expect, it } from 'vitest';

import { STEPS, stepBelow, deviceTier, Budget, profileFor } from './aparelho';

describe('leitor se ajusta ao celular', () => {
  it('memória pouca ou poucos núcleos é celular fraco', () => {
    expect(deviceTier({ hardwareConcurrency: 8, deviceMemory: 2 })).toBe('fraco');
    expect(deviceTier({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe('fraco');
    expect(deviceTier({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe('medio');
    expect(deviceTier({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe('forte');
    // Sem pista (iPhone, Firefox): médio.
    expect(deviceTier({})).toBe('medio');
    expect(deviceTier({ hardwareConcurrency: 6 })).toBe('medio');
  });

  it('nunca pede 4K à câmera; o fraco pede menos e lê com um leitor só', () => {
    for (const n of ['fraco', 'medio', 'forte'] as const) {
      const p = profileFor(n);
      expect(Math.max(p.camera.w, p.camera.h)).toBeLessThanOrEqual(1920);
      expect(p.camera.w / p.camera.h).toBeCloseTo(4 / 3);
    }
    const weak = profileFor('fraco'),
      strong = profileFor('forte');
    expect(weak.camera.w).toBeLessThan(strong.camera.w);
    expect(weak.leitores).toBe(1);
    expect(weak.maxPorS).toBeLessThan(strong.maxPorS);
    expect(weak.ocupacao).toBeLessThan(strong.ocupacao);
    expect(weak.fpsCena).toBeLessThan(60);
  });

  it('desce um degrau de resolução por vez e para no menor', () => {
    expect(stepBelow(4000, 3000)).toEqual(STEPS[0]);
    expect(stepBelow(1920, 1440)).toEqual(STEPS[1]);
    expect(stepBelow(1440, 1920)).toEqual(STEPS[1]);
    expect(stepBelow(1280, 720)).toEqual(STEPS[2]);
    expect(stepBelow(960, 720)).toBeNull();
    expect(stepBelow(640, 480)).toBeNull();
  });

  it('leitura lenta espaça a próxima; rápida só respeita o máximo por segundo', () => {
    const o = new Budget(0.4, 8);
    // 10 ms: o limite é 8 por segundo (125 ms entre o começo de uma e da outra).
    o.registrar(10);
    expect(o.espera(10)).toBe(115);
    // 200 ms ocupando no máximo 40% do tempo: espera 300 ms.
    const slow = new Budget(0.4, 8);
    slow.registrar(200);
    expect(slow.espera(200)).toBe(300);
    // Uma rápida depois de várias lentas ainda espera pela média.
    expect(slow.espera(20)).toBeGreaterThan(200);
  });

  it('com dois leitores juntos, cada um lê na metade do ritmo', () => {
    const o = new Budget(1, 20);
    o.registrar(10);
    expect(o.espera(10, 1)).toBe(40);
    expect(o.espera(10, 2)).toBe(90);
  });

  it('ignora tempo inválido', () => {
    const o = new Budget(0.5, 10);
    o.registrar(Number.NaN);
    o.registrar(-1);
    expect(o.mediaMs).toBe(0);
  });
});
