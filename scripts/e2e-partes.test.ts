import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { dividir, nomeDe } from '../e2e/partes.mjs';

const TOTAL = 10;
const linhas = [
  ...Array.from({ length: 6 }, (_, i) => `acessibilidade.spec.ts:${i}:5 › tela ${i}`),
  'compra.spec.ts:10:1 › paga com PIX',
  'etiquetas.spec.ts:7:1 › gera a etiqueta',
  'etiquetas.spec.ts:20:1 › imprime a etiqueta',
  'varredura.spec.ts:72:1 › todas as telas do painel sem erro',
  ...Array.from({ length: 20 }, (_, i) => `arquivo${i}.spec.ts:1:1 › teste`),
];

describe('divisão dos testes ponta a ponta', () => {
  it('cada teste cai em exatamente uma parte, em qualquer número de partes', () => {
    for (const total of [1, 3, TOTAL, 40]) {
      const partes = dividir(linhas, total, {});
      expect(partes).toHaveLength(total);
      expect(partes.flatMap(p => p.linhas).sort()).toEqual([...linhas].sort());
    }
  });

  it('um arquivo fica inteiro numa parte, na ordem; só os mais longos são divididos', () => {
    const partes = dividir(linhas, TOTAL, {}).map(p => p.linhas);
    const comEtiquetas = partes.filter(p => p.some(l => l.startsWith('etiquetas')));
    expect(comEtiquetas).toHaveLength(1);
    expect(comEtiquetas[0].filter(l => l.startsWith('etiquetas'))).toEqual(
      linhas.filter(l => l.startsWith('etiquetas')),
    );
    expect(partes.filter(p => p.some(l => l.startsWith('acessibilidade'))).length).toBeGreaterThan(1);
  });

  it('usa o tempo medido, sem depender da linha do teste', () => {
    expect(nomeDe('a.spec.ts:12:3 › grupo › título')).toBe('a.spec.ts › grupo › título');
    const partes = dividir(['a.spec.ts:1:1 › longo', 'b.spec.ts:1:1 › x', 'c.spec.ts:1:1 › y'], 2, {
      'a.spec.ts › longo': 60,
    });
    expect(partes.map(p => p.linhas.length).sort()).toEqual([1, 2]);
  });

  it('o deploy.yml roda todas as partes', () => {
    const yml = readFileSync('.github/workflows/deploy.yml', 'utf8');
    const partes = /parte: \[([\d, ]+)\]/.exec(yml)![1].split(',').map(Number);
    expect(partes).toEqual(Array.from({ length: TOTAL }, (_, i) => i + 1));
    expect(yml).toContain(`E2E_PARTE: \${{ matrix.parte }}/${TOTAL}`);
  });
});
