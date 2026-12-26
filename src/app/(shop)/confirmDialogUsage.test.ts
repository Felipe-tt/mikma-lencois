import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const filePath = join(dir, entry);
    if (statSync(filePath).isDirectory()) return listFiles(filePath);
    return /\.tsx?$/.test(entry) && !/\.test\./.test(entry) ? [filePath] : [];
  });
}

// Na loja, a pergunta perigosa (desistir, cancelar, remover) abre com o foco
// no botão seguro. Ele precisa dizer o que faz ("Não cancelar", "Manter o
// cartão"): o "Voltar" padrão, ao lado de "Cancelar pedido", não diz.
describe('confirmações perigosas da loja', () => {
  it('trazem um cancelLabel próprio', () => {
    const offenders = ['src/app/(shop)', 'src/components/order', 'src/components/auth', 'src/components/checkout']
      .flatMap(listFiles)
      .flatMap(f => {
        const calls = readFileSync(f, 'utf8').match(/confirmDialog\(\{[\s\S]*?\}\)/g) ?? [];
        return calls
          .filter(c => /variant:\s*'danger'/.test(c) && !/cancelLabel:/.test(c))
          .map(c => `${f}: ${c.slice(0, 80)}`);
      });
    expect(offenders).toEqual([]);
  });
});
