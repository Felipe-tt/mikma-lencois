import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// confirmDialog devolve { confirmed, value }, um objeto: `if (!ok)` nunca
// barra nada e tocar em Cancelar seguia com a ação (aconteceu no "Cliente
// quer manter o pedido"). Toda chamada no painel tem que desestruturar.
function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const filePath = join(dir, entry);
    if (statSync(filePath).isDirectory()) return listFiles(filePath);
    return /\.tsx?$/.test(entry) && !/\.test\./.test(entry) ? [filePath] : [];
  });
}

describe('uso do confirmDialog no painel', () => {
  it('sempre lê o confirmed do resultado', () => {
    const offenders = ['src/app/painel', 'src/components/seller']
      .flatMap(listFiles)
      .flatMap(f =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((line, i) => ({ f, i: i + 1, linha: line }))
          .filter(({ linha }) => /\b(const|let)\s+\w+\s*=\s*await\s+confirmDialog\(/.test(linha)),
      )
      .map(({ f, i }) => `${f}:${i}`);
    expect(offenders).toEqual([]);
  });
});
