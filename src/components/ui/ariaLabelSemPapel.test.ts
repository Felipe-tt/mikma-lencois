import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// aria-label numa div ou span sem role é proibido pelo ARIA (o axe acusa
// aria-prohibited-attr) e o leitor de tela o ignora. Era o caso dos
// esqueletos com aria-busy: o "Carregando" vai num <span className="sr-only">.
function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const filePath = join(dir, entry);
    if (statSync(filePath).isDirectory()) return listFiles(filePath);
    return /\.tsx$/.test(entry) ? [filePath] : [];
  });
}

interface Tag {
  attrs: string;
  line: number;
}

/** Atributos de cada <div> e <span> do arquivo (pula o `>` dentro de {...}). */
function genericTags(src: string): Tag[] {
  const tags: Tag[] = [];
  const open = /<(div|span)\b/g;
  let m: RegExpExecArray | null;
  while ((m = open.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push({ attrs: src.slice(m.index + m[0].length, i), line: src.slice(0, m.index).split('\n').length });
  }
  return tags;
}

// Esqueletos da vitrine de produtos: ficam para a mudança que está mexendo
// nessas telas. Quando saírem, o segundo teste pede para tirar daqui.
const PENDENTES = ['src/app/(shop)/produtos/loading.tsx', 'src/app/(shop)/produtos/[slug]/loading.tsx'];

const isOffender = ({ attrs }: Tag) =>
  /\baria-label=/.test(attrs) && !/\brole=/.test(attrs) && !/\{\s*\.\.\./.test(attrs);

const offendersIn = (f: string) =>
  genericTags(readFileSync(f, 'utf8'))
    .filter(isOffender)
    .map(({ line }) => `${f}:${line}`);

describe('aria-label só em elemento com papel', () => {
  it('nenhuma div ou span sem role leva aria-label', () => {
    const offenders = listFiles('src')
      .filter(f => !PENDENTES.includes(f))
      .flatMap(offendersIn);
    expect(offenders).toEqual([]);
  });

  it('a lista de pendentes só tem arquivo que ainda tem o problema', () => {
    expect(PENDENTES.filter(f => offendersIn(f).length === 0)).toEqual([]);
  });

  it('o leitor acha a tag com aria-busy e aria-label', () => {
    const tags = genericTags('<div aria-busy="true" onClick={() => a > b} aria-label="Carregando">');
    expect(tags).toHaveLength(1);
    expect(tags[0].attrs).toMatch(/aria-label="Carregando"/);
  });
});
