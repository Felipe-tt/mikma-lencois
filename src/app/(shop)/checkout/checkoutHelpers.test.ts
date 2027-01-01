import { afterEach, describe, expect, it, vi } from 'vitest';

import { addressUntouched, clearGuestDraft, fillBlanks, readGuestDraft, saveGuestDraft } from './checkoutHelpers';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rascunho do convidado no checkout (e-mail e aceite)', () => {
  it('guarda o e-mail e o aceite em partes e devolve os dois depois de recarregar', () => {
    vi.stubGlobal('sessionStorage', memoryStorage());
    expect(readGuestDraft()).toEqual({ email: '', terms: false });
    saveGuestDraft({ email: 'rita@exemplo.com' });
    saveGuestDraft({ terms: true });
    expect(readGuestDraft()).toEqual({ email: 'rita@exemplo.com', terms: true });
    clearGuestDraft();
    expect(readGuestDraft()).toEqual({ email: '', terms: false });
  });

  it('valor estranho guardado na aba não vira e-mail nem aceite', () => {
    const s = memoryStorage();
    s.setItem('mikma-checkout-guest', JSON.stringify({ email: 42, terms: 'sim' }));
    vi.stubGlobal('sessionStorage', s);
    expect(readGuestDraft()).toEqual({ email: '', terms: false });
    s.setItem('mikma-checkout-guest', '{quebrado');
    expect(readGuestDraft()).toEqual({});
  });

  it('sem storage (dados do site bloqueados) não quebra o checkout', () => {
    const blocked = () => {
      throw new DOMException('bloqueado', 'SecurityError');
    };
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(readGuestDraft()).toEqual({});
    expect(() => saveGuestDraft({ email: 'a@b.co' })).not.toThrow();
    expect(() => clearGuestDraft()).not.toThrow();
  });
});

describe('convidado que entra na conta no meio da compra', () => {
  it('completa só o que está vazio', () => {
    expect(fillBlanks({ name: 'Ana', phone: ' ' }, { name: 'Ana Souza', phone: '(44) 99999-0000' })).toEqual({
      name: 'Ana',
      phone: '(44) 99999-0000',
    });
  });
  it('o endereço salvo entra enquanto ela não escolheu outro', () => {
    expect(addressUntouched({ cep: '', number: '' }, '87000-000', '')).toBe(true);
    expect(addressUntouched({ cep: '01001-000', number: '' }, '87000-000', '01001000')).toBe(true);
    expect(addressUntouched({ cep: '01001-000', number: '' }, '87000-000', '')).toBe(false);
    expect(addressUntouched({ cep: '87000-000', number: '10' }, '87000-000', '')).toBe(false);
  });
});
