import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * As faixas de status usam a paleta clara do Tailwind (bg-emerald-50,
 * text-amber-800...) e o globals.css troca essas cores no modo escuro.
 * Classe que fica de fora (ex.: bg-emerald-50/60) aparece como bloco claro
 * com o texto claro por cima, ilegível. Este teste acha toda classe dessas
 * usada sem variante dark: própria e confere que o globals.css a cobre.
 */
const ROOT = join(process.cwd(), 'src');
const css = readFileSync(join(ROOT, 'app/globals.css'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return p.endsWith('.tsx') && !p.includes('.test.') ? [p] : [];
  });
}

const CLASS = /(?<![\w:-])(bg|border|text)-(red|green|emerald|amber)-(\d{2,3})(\/\d+)?(?![\w/-])/g;
const LIGHT: Record<string, string[]> = {
  bg: ['50', '100'],
  border: ['100', '200', '300'],
  text: ['600', '700', '800', '900'],
};

describe('modo escuro das faixas de status', () => {
  it('toda cor clara de status usada sem dark: tem troca no globals.css', () => {
    const missing = new Set<string>();
    for (const file of files(ROOT)) {
      // Por className: quem já declara o próprio dark: daquela propriedade fica de fora.
      for (const [attr] of readFileSync(file, 'utf8').matchAll(/className=(?:"[^"]*"|\{`[^`]*`\})/g)) {
        for (const m of attr.matchAll(CLASS)) {
          const [token, prop, , shade] = m;
          if (!LIGHT[prop].includes(shade) || attr.includes(`dark:${prop}-`)) continue;
          if (!new RegExp(`\\.${token.replace('/', '\\\\/')}\\s*[,)]`).test(css)) {
            missing.add(`${token} (${file.slice(ROOT.length + 1)})`);
          }
        }
      }
    }
    expect([...missing]).toEqual([]);
  });
});
