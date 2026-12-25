import { describe, expect, it } from 'vitest';

import {
  Schedule,
  fit,
  fullFor,
  cornerWindow,
  centerWindow,
  fullWindow,
  jsqrWindow,
  magnifierWindow,
  followWindow,
  toVideo,
  isSmall,
} from './windows';

describe('janelas do leitor', () => {
  it('imagem inteira vai em Full HD no máximo, sem ampliar', () => {
    expect(fullWindow(3840, 2160)).toMatchObject({ x: 0, y: 0, w: 3840, h: 2160, ow: 1920, oh: 1080 });
    expect(fullWindow(1280, 720)).toMatchObject({ ow: 1280, oh: 720 });
  });

  it('o meio sai sem reduzir em Full HD e a lupa amplia', () => {
    expect(centerWindow(1920, 1080)).toMatchObject({ x: 480, y: 270, w: 960, h: 540, ow: 960, oh: 540 });
    const magnifier = magnifierWindow(1920, 1080);
    expect(magnifier.realce).toBe(true);
    expect(magnifier.ow).toBe(1280);
    expect(magnifier.ow / magnifier.w).toBeGreaterThan(2);
  });

  it('os quatro cantos cobrem a imagem toda', () => {
    const vw = 1920,
      vh = 1080;
    for (const [x, y] of [
      [0, 0],
      [vw - 1, 0],
      [vw - 1, vh - 1],
      [0, vh - 1],
      [vw / 2, vh / 2],
    ]) {
      const inside = [0, 1, 2, 3]
        .map(i => cornerWindow(vw, vh, i))
        .some(j => x >= j.x && x <= j.x + j.w && y >= j.y && y <= j.y + j.h);
      expect(inside).toBe(true);
    }
  });

  it('seguir fica dentro do vídeo e amplia a etiqueta pequena', () => {
    const j = followWindow('a', { x: 1880, y: 10, w: 30, h: 30 }, 1920, 1080);
    expect(j.x + j.w).toBeLessThanOrEqual(1920);
    expect(j.y).toBeGreaterThanOrEqual(0);
    expect(j.ow / j.w).toBeCloseTo(4, 5);
  });

  it('cantos voltam para pixels do vídeo', () => {
    const j = fit('t', { x: 100, y: 50, w: 400, h: 200 }, false, 800);
    expect(toVideo(j, { x: 400, y: 200 })).toEqual({ x: 300, y: 150 });
  });

  it('etiqueta pequena: abaixo do que a imagem inteira lê com folga', () => {
    expect(isSmall(60, 1920, 1080)).toBe(true);
    expect(isSmall(120, 1920, 1080)).toBe(false);
    expect(isSmall(120, 3840, 2160)).toBe(true);
  });

  it('a agenda passa por todas as janelas e intercala seguir a cada três', () => {
    const a = new Schedule();
    const ids = Array.from(
      { length: 60 },
      () => a.proxima(1920, 1080, [{ chave: 'x', caixa: { x: 10, y: 10, w: 40, h: 40 } }]).id,
    );
    expect(ids.filter(id => id.startsWith('seguir:')).length).toBe(20);
    for (const id of ['inteiro', 'centro', 'lupa+', 'centro+', 'inteiro+', 'canto0', 'canto1']) {
      expect(ids).toContain(id);
    }
    const none = new Schedule();
    const ids2 = Array.from({ length: 14 }, () => none.proxima(1920, 1080, []).id);
    expect(ids2.filter(id => id === 'inteiro').length).toBe(7);
  });

  it('etiquetas grandes encolhem a passada da imagem inteira; pequenas ou nenhuma, Full HD', () => {
    expect(fullFor(null, 1920, 1080)).toBe(1920);
    expect(fullFor(60, 1920, 1080)).toBe(1920);
    expect(fullFor(400, 1920, 1080)).toBe(960);
    const middle = fullFor(300, 3840, 2160);
    expect(middle).toBeGreaterThan(960);
    expect(middle).toBeLessThan(1920);
  });

  it('celular mexendo: só a imagem inteira (e o seguir)', () => {
    const a = new Schedule();
    const ids = Array.from({ length: 12 }, () => a.proxima(1920, 1080, [], { movendo: true, inteiroMax: 1280 }));
    expect(new Set(ids.map(j => j.id))).toEqual(new Set(['inteiro']));
    expect(ids[0].ow).toBe(1280);
  });

  it('jsQR alterna a imagem inteira reduzida e o meio sem reduzir', () => {
    const full = jsqrWindow(0, 1280, 960, 720);
    expect(full).toMatchObject({ id: 'inteiro', x: 0, y: 0, w: 1280, h: 960, ow: 720, oh: 540 });
    const middle = jsqrWindow(1, 1280, 960, 720);
    // Quadrado no meio (onde fica a mira), com 60% do lado menor, sem reduzir.
    expect(middle).toMatchObject({ id: 'centro', w: 576, h: 576, ow: 576, oh: 576 });
    expect(middle.x + middle.w / 2).toBe(640);
    expect(middle.y + middle.h / 2).toBe(480);
    // Cantos achados no meio voltam para pixels do vídeo.
    expect(toVideo(middle, { x: 0, y: 0 })).toEqual({ x: middle.x, y: middle.y });
    // Imagem já pequena não amplia.
    expect(jsqrWindow(0, 640, 480, 720)).toMatchObject({ ow: 640, oh: 480 });
    expect(jsqrWindow(3, 1920, 1440, 560)).toMatchObject({ ow: 560, oh: 560 });
  });
});
