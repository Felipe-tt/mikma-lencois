import { describe, expect, it } from 'vitest';

import { DEGRAUS, degrauAbaixo, nivelDoAparelho, Orcamento, perfilDo } from './aparelho';

describe('leitor se ajusta ao celular', () => {
  it('memória pouca ou poucos núcleos é celular fraco', () => {
    expect(nivelDoAparelho({ hardwareConcurrency: 8, deviceMemory: 2 })).toBe('fraco');
    expect(nivelDoAparelho({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe('fraco');
    expect(nivelDoAparelho({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe('medio');
    expect(nivelDoAparelho({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe('forte');
    // Sem pista (iPhone, Firefox): médio.
    expect(nivelDoAparelho({})).toBe('medio');
    expect(nivelDoAparelho({ hardwareConcurrency: 6 })).toBe('medio');
  });

  it('nunca pede 4K à câmera; o fraco pede menos e lê com um leitor só', () => {
    for (const n of ['fraco', 'medio', 'forte'] as const) {
      const p = perfilDo(n);
      expect(Math.max(p.camera.w, p.camera.h)).toBeLessThanOrEqual(1920);
      expect(p.camera.w / p.camera.h).toBeCloseTo(4 / 3);
    }
    const fraco = perfilDo('fraco'),
      forte = perfilDo('forte');
    expect(fraco.camera.w).toBeLessThan(forte.camera.w);
    expect(fraco.leitores).toBe(1);
    expect(fraco.maxPorS).toBeLessThan(forte.maxPorS);
    expect(fraco.ocupacao).toBeLessThan(forte.ocupacao);
    expect(fraco.fpsCena).toBeLessThan(60);
  });

  it('desce um degrau de resolução por vez e para no menor', () => {
    expect(degrauAbaixo(4000, 3000)).toEqual(DEGRAUS[0]);
    expect(degrauAbaixo(1920, 1440)).toEqual(DEGRAUS[1]);
    expect(degrauAbaixo(1440, 1920)).toEqual(DEGRAUS[1]);
    expect(degrauAbaixo(1280, 720)).toEqual(DEGRAUS[2]);
    expect(degrauAbaixo(960, 720)).toBeNull();
    expect(degrauAbaixo(640, 480)).toBeNull();
  });

  it('leitura lenta espaça a próxima; rápida só respeita o máximo por segundo', () => {
    const o = new Orcamento(0.4, 8);
    // 10 ms: o limite é 8 por segundo (125 ms entre o começo de uma e da outra).
    o.registrar(10);
    expect(o.espera(10)).toBe(115);
    // 200 ms ocupando no máximo 40% do tempo: espera 300 ms.
    const lento = new Orcamento(0.4, 8);
    lento.registrar(200);
    expect(lento.espera(200)).toBe(300);
    // Uma rápida depois de várias lentas ainda espera pela média.
    expect(lento.espera(20)).toBeGreaterThan(200);
  });

  it('com dois leitores juntos, cada um lê na metade do ritmo', () => {
    const o = new Orcamento(1, 20);
    o.registrar(10);
    expect(o.espera(10, 1)).toBe(40);
    expect(o.espera(10, 2)).toBe(90);
  });

  it('ignora tempo inválido', () => {
    const o = new Orcamento(0.5, 10);
    o.registrar(Number.NaN);
    o.registrar(-1);
    expect(o.mediaMs).toBe(0);
  });
});
