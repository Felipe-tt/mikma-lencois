import { describe, expect, it } from 'vitest';

import { escolherTestes } from '../e2e/escolher-testes.mjs';

describe('testes ponta a ponta de um PR', () => {
  it('só telas de conta: roda os testes da conta', () => {
    const r = escolherTestes(['src/app/(auth)/auth.css', 'e2e/tests/conta.spec.ts']);
    expect(r).toContain('/entrar.spec.ts');
    expect(r).not.toContain('correios');
  });

  it('qualquer arquivo de fora, ou nenhum arquivo: roda tudo', () => {
    expect(escolherTestes(['src/app/(auth)/auth.css', 'src/lib/auth/loginTicket.ts'])).toBe('');
    expect(escolherTestes(['.github/workflows/deploy.yml'])).toBe('');
    expect(escolherTestes([])).toBe('');
  });
});
