import { describe, expect, it } from 'vitest';

import { pickLatestPerDevice, pushDeviceKey, tokensToReplace } from './pushTokens';

describe('tokens de push por aparelho', () => {
  it('ativar no computador não apaga o token do celular', () => {
    const mine = [
      { id: 'celular', device: 'A', updatedAtMs: 1 },
      { id: 'pc-velho', device: 'B', updatedAtMs: 1 },
    ];
    expect(tokensToReplace(mine, 'pc-novo', 'B')).toEqual(['pc-velho']);
  });

  it('token antigo sem aparelho sai; o próprio token fica', () => {
    const mine = [
      { id: 'legado', updatedAtMs: 1 },
      { id: 'pc', device: 'B', updatedAtMs: 1 },
    ];
    expect(tokensToReplace(mine, 'pc', 'B')).toEqual(['legado']);
  });

  it('sem cookie de aparelho, fica um token por pessoa como antes', () => {
    const mine = [
      { id: 'a', device: 'A', updatedAtMs: 1 },
      { id: 'b', updatedAtMs: 1 },
    ];
    expect(tokensToReplace(mine, 'novo', null)).toEqual(['a', 'b']);
  });

  it('no envio: um token por aparelho de cada pessoa, o mais recente', () => {
    const { keep, stale } = pickLatestPerDevice([
      { id: 'cel', uid: 'u1', device: 'A', updatedAtMs: 5 },
      { id: 'pc-velho', uid: 'u1', device: 'B', updatedAtMs: 1 },
      { id: 'pc', uid: 'u1', device: 'B', updatedAtMs: 9 },
      { id: 'outra', uid: 'u2', device: 'B', updatedAtMs: 2 },
      { id: 'sem-uid-1', updatedAtMs: 1 },
      { id: 'sem-uid-2', updatedAtMs: 1 },
    ]);
    expect(keep.sort()).toEqual(['cel', 'outra', 'pc', 'sem-uid-1', 'sem-uid-2']);
    expect(stale).toEqual(['pc-velho']);
  });

  it('no banco fica o hash do aparelho, não o id do cookie', () => {
    const k = pushDeviceKey('abcdefghijklmnopqrstuvwxyz');
    expect(k).toMatch(/^[0-9a-f]{32}$/);
    expect(k).not.toContain('abcdef');
  });
});
