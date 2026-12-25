import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Na loja, a pergunta que cancela ou desiste de um pedido não pode ter o
// botão de fechar chamado "Cancelar" (o padrão): ao lado de "Cancelar
// pedido" ou de "Vamos cancelar o pedido", o cliente lia como a ação.
function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const filePath = join(dir, entry);
    if (statSync(filePath).isDirectory()) return listFiles(filePath);
    return /\.tsx$/.test(entry) ? [filePath] : [];
  });
}

describe('rótulo do botão de fechar nas confirmações da loja', () => {
  it('cancelar ou desistir de pedido traz um cancelLabel próprio', () => {
    const offenders = [...listFiles('src/app/(shop)'), ...listFiles('src/components/order')].flatMap(f => {
      const chamadas = readFileSync(f, 'utf8').match(/confirmDialog\(\{[\s\S]*?\}\)/g) ?? [];
      return chamadas
        .filter(c => /confirmLabel:\s*'(Cancelar|Desistir)/.test(c) && !/cancelLabel:/.test(c))
        .map(c => `${f}: ${c.slice(0, 80)}`);
    });
    expect(offenders).toEqual([]);
  });
});
