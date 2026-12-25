import { describe, expect, it } from 'vitest';

import { conversationIdFor } from './conversationId';

describe('conversationIdFor', () => {
  it('endereço comum continua com o mesmo ID de antes', () => {
    expect(conversationIdFor('Ana_Silva@Example.com')).toBe('ana_silva@example.com');
  });

  it('"+" e "_" no mesmo lugar não caem na mesma conversa', () => {
    const plusAddress = conversationIdFor('ana+loja@example.com');
    expect(plusAddress).not.toBe(conversationIdFor('ana_loja@example.com'));
    expect(plusAddress).toMatch(/^ana_loja@example\.com\+[0-9a-f]{12}$/);
    expect(conversationIdFor('ANA+loja@example.com')).toBe(plusAddress);
  });

  it('sem barra no ID (vira caminho no Firestore)', () => {
    expect(conversationIdFor('a/b@example.com')).not.toContain('/');
  });
});
