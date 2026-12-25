import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// confirmDialog devolve { confirmed, value }, um objeto: `if (!ok)` nunca
// barra nada e tocar em Cancelar seguia com a ação (aconteceu no "Cliente
// quer manter o pedido"). Toda chamada no painel tem que desestruturar.
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap(nome => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.tsx?$/.test(nome) && !/\.test\./.test(nome) ? [caminho] : [];
  });
}

describe('uso do confirmDialog no painel', () => {
  it('sempre lê o confirmed do resultado', () => {
    const errados = ['src/app/painel', 'src/components/seller']
      .flatMap(arquivos)
      .flatMap(f =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((linha, i) => ({ f, i: i + 1, linha }))
          .filter(({ linha }) => /\b(const|let)\s+\w+\s*=\s*await\s+confirmDialog\(/.test(linha)),
      )
      .map(({ f, i }) => `${f}:${i}`);
    expect(errados).toEqual([]);
  });
});
