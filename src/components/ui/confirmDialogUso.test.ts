import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// confirmDialog devolve { confirmed, value }, um objeto: `if (!ok)` nunca
// barra nada e tocar em Cancelar seguia com a ação. Aconteceu em "Desistir
// da compra" e "Já recebi" (cliente), "Manter o pedido" (cliente e painel)
// e "Remover o certificado" da nota fiscal. Toda chamada no src tem que
// ler o confirmed.
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap(nome => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.tsx?$/.test(nome) && !/\.test\./.test(nome) ? [caminho] : [];
  });
}

/** Resultado guardado numa variável solta ou testado direto no if. */
const ERRADO = [
  /\b(?:const|let|var)\s+\w+\s*=\s*await\s+confirmDialog\(/,
  /\bif\s*\(\s*!?\s*\(?\s*await\s+confirmDialog\(/,
];

describe('uso do confirmDialog', () => {
  it('sempre lê o confirmed do resultado, em todo o src', () => {
    const errados = arquivos('src')
      .flatMap(f =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((linha, i) => ({ f, i: i + 1, linha }))
          .filter(({ linha }) => ERRADO.some(re => re.test(linha))),
      )
      .map(({ f, i }) => `${f}:${i}`);
    expect(errados).toEqual([]);
  });

  it('o padrão pega os erros que já aconteceram', () => {
    expect(ERRADO.some(re => re.test("    const ok = await confirmDialog({ message: 'Manter?' });"))).toBe(true);
    expect(ERRADO.some(re => re.test('    if (!(await confirmDialog({ message: "x" }))) return;'))).toBe(true);
    expect(ERRADO.some(re => re.test("    const { confirmed } = await confirmDialog({ message: 'Manter?' });"))).toBe(
      false,
    );
  });
});
