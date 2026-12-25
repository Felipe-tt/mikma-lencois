import { readFileSync } from 'fs';

import { describe, expect, it } from 'vitest';

import { STORE_DEFAULTS, withStoreDefaults } from './store-settings';

describe('origem dos produtos (CDC, art. 31)', () => {
  it('é Brasil por padrão', () => {
    expect(STORE_DEFAULTS.productOrigin).toBe('Brasil');
    expect(withStoreDefaults(undefined).productOrigin).toBe('Brasil');
    expect(withStoreDefaults({ storeName: 'Mikma' }).productOrigin).toBe('Brasil');
  });

  it('salva vazia (antes do padrão existir) volta para Brasil', () => {
    expect(withStoreDefaults({ productOrigin: '' }).productOrigin).toBe('Brasil');
    expect(withStoreDefaults({ productOrigin: '  ' }).productOrigin).toBe('Brasil');
  });

  it('respeita o que a loja escreveu', () => {
    expect(withStoreDefaults({ productOrigin: 'Brasil (Blumenau/SC)' }).productOrigin).toBe('Brasil (Blumenau/SC)');
  });
});

describe('campos que o vendedor grava (firestore.rules, sellerKeysOnly)', () => {
  const rules = readFileSync('firestore.rules', 'utf8');
  const bloco = rules.slice(rules.indexOf('function sellerKeysOnly()'));
  const lista = bloco.slice(bloco.indexOf('hasOnly(['), bloco.indexOf(']);'));
  const doVendedor = [...lista.matchAll(/'([A-Za-z0-9]+)'/g)].map(m => m[1]);
  // Dinheiro, modos de teste, nota fiscal, taxas e o teto de peças
  // reservadas por cliente (segurança do estoque): só o admin.
  const soAdmin = (k: string) =>
    /^(nfe|abacateFee(?!Notice))/.test(k) ||
    [
      'abacatePaySandboxMode',
      'uberDirectSandboxMode',
      'pixDiscountPct',
      'pixDiscountThresholdCents',
      'freeShippingThresholdCents',
      'freeShippingMaxLossCents',
      'uberOverspendMarginCents',
      'uberOverspendMarginPct',
      'creditMinOrderCents',
      'maxReservedUnitsPerCustomer',
    ].includes(k);
  // Sem campo no painel: ninguém da equipe grava pelo navegador.
  const semTela = ['heroSubtitle', 'foundedYear', 'bedSizeRows', 'bedSizeColumns'];

  it('lista só campos que existem e nenhum de dinheiro', () => {
    expect(doVendedor.length).toBeGreaterThan(50);
    for (const k of doVendedor) {
      expect(Object.keys(STORE_DEFAULTS), k).toContain(k);
      expect(soAdmin(k), k).toBe(false);
    }
  });

  it('campo novo precisa ser classificado (vendedor, só admin ou sem tela)', () => {
    for (const k of Object.keys(STORE_DEFAULTS)) {
      expect(doVendedor.includes(k) || soAdmin(k) || semTela.includes(k), k).toBe(true);
    }
  });
});
