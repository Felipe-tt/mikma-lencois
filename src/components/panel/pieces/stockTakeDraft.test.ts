import { describe, expect, it } from 'vitest';

import { isOldDraft } from './stockTakeDraft';

const HOUR = 60 * 60 * 1000;
const now = Date.UTC(2026, 0, 10, 15);

describe('isOldDraft', () => {
  it('contagem de hoje segue sem perguntar; a de outro dia ou sem data pergunta', () => {
    expect(isOldDraft({ escopo: '', codigos: ['A'], em: now - 2 * HOUR }, now)).toBe(false);
    expect(isOldDraft({ escopo: '', codigos: ['A'], em: now - 24 * HOUR }, now)).toBe(true);
    expect(isOldDraft({ escopo: '', codigos: ['A'] }, now)).toBe(true);
  });

  it('lista vazia não pergunta nada', () => {
    expect(isOldDraft({ escopo: '', codigos: [], em: 0 }, now)).toBe(false);
  });
});
