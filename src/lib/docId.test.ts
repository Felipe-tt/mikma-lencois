import { describe, expect, it } from 'vitest';

import { isDocId } from './docId';

describe('isDocId', () => {
  it('aceita ids comuns', () => {
    expect(isDocId('p1')).toBe(true);
    expect(isDocId('lencol-casal_01')).toBe(true);
  });
  it('recusa o que o Firestore não aceita', () => {
    expect(isDocId('https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg')).toBe(false);
    expect(isDocId('')).toBe(false);
    expect(isDocId('.')).toBe(false);
    expect(isDocId('..')).toBe(false);
    expect(isDocId('__x__')).toBe(false);
    expect(isDocId('a'.repeat(1501))).toBe(false);
    expect(isDocId(undefined)).toBe(false);
  });
});
