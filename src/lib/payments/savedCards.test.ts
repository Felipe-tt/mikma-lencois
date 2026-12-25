import { describe, it, expect, beforeAll } from 'vitest';

import { encryptPii } from '@/lib/platform/piiCrypto';

import {
  cardAddressKey,
  cardAddressTag,
  cardEnv,
  cleanLabel,
  isCardId,
  normalizeBrand,
  normalizeLastFour,
  openCardToken,
  sealCardToken,
} from './savedCards';

beforeAll(() => {
  process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
});

describe('cartões salvos: dados que vêm da AbacatePay e do cliente', () => {
  it('bandeira normalizada, desconhecida vira OTHER', () => {
    expect(normalizeBrand('VISA')).toBe('VISA');
    expect(normalizeBrand('mastercard')).toBe('MASTERCARD');
    expect(normalizeBrand('American Express')).toBe('AMEX');
    expect(normalizeBrand('hiper')).toBe('HIPERCARD');
    expect(normalizeBrand('<script>')).toBe('OTHER');
    expect(normalizeBrand(undefined)).toBe('OTHER');
  });

  it('final do cartão: só 4 dígitos', () => {
    expect(normalizeLastFour('4242')).toBe('4242');
    expect(normalizeLastFour('**** 4242')).toBe('4242');
    expect(normalizeLastFour('42')).toBe('');
    expect(normalizeLastFour(null)).toBe('');
  });

  it('apelido: uma linha, sem controle nem tags, até 30 caracteres', () => {
    expect(cleanLabel('  Cartão\n  da   empresa ')).toBe('Cartão da empresa');
    expect(cleanLabel('Pessoal\u0000<b>')).toBe('Pessoalb');
    expect(cleanLabel('x'.repeat(50))).toHaveLength(30);
    expect(cleanLabel(undefined)).toBe('');
  });

  it('id do cartão salvo tem formato próprio (nada de cardToken ou caminho)', () => {
    expect(isCardId('sc_AbCdEfGhIjKlMnOpQrSt')).toBe(true);
    expect(isCardId('dev_card_4242')).toBe(false);
    expect(isCardId('sc_../../users/x')).toBe(false);
    expect(isCardId(42)).toBe(false);
  });

  it('ambiente: teste e produção separados', () => {
    expect(cardEnv(true)).toBe('test');
    expect(cardEnv(false)).toBe('live');
  });
});

describe('cartões salvos: cardToken cifrado e amarrado ao documento', () => {
  const ctx = { id: 'sc_AbCdEfGhIjKlMnOpQrSt', uid: 'u1', env: 'live' as const };

  it('abre só no mesmo documento, dono e ambiente', () => {
    const sealed = sealCardToken('tok_real_123', ctx);
    expect(sealed.startsWith('card1:')).toBe(true);
    expect(sealed).not.toContain('tok_real_123');
    expect(openCardToken(sealed, ctx)).toBe('tok_real_123');
    // Copiado para o cartão de outra pessoa, outro id ou outro ambiente: não abre.
    expect(openCardToken(sealed, { ...ctx, uid: 'u2' })).toBe('');
    expect(openCardToken(sealed, { ...ctx, id: 'sc_ZZZZZZZZZZZZZZZZZZZZ' })).toBe('');
    expect(openCardToken(sealed, { ...ctx, env: 'test' })).toBe('');
  });

  it('adulterado, de outra chave ou no formato do CPF: não abre', () => {
    const sealed = sealCardToken('tok_real_123', ctx);
    const [iv, data, tag] = sealed.slice(6).split('.');
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] ^= 1;
    expect(openCardToken(`card1:${iv}.${flipped.toString('base64url')}.${tag}`, ctx)).toBe('');
    // A chave do CPF não serve para o cartão (chaves derivadas separadas).
    expect(openCardToken(encryptPii('tok_real_123'), ctx)).toBe('');
    expect(openCardToken(undefined, ctx)).toBe('');
    process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString('base64');
    expect(openCardToken(sealed, ctx)).toBe('');
    process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  });

  it('marca do endereço: por conta, sem o endereço em claro', () => {
    const a = cardAddressTag('u1', '01310100|9100|');
    expect(a).toBe(cardAddressTag('u1', '01310100|9100|'));
    expect(a).not.toBe(cardAddressTag('u2', '01310100|9100|'));
    expect(a).not.toBe(cardAddressTag('u1', '01310100|9101|'));
    expect(a).not.toContain('01310100');
  });

  it('endereço: CEP com ou sem traço e maiúsculas dão a mesma chave', () => {
    expect(cardAddressKey({ cep: '01310-100', number: ' 9100 ', complement: 'Apto  12' })).toBe(
      cardAddressKey({ cep: '01310100', number: '9100', complement: 'apto 12' }),
    );
    expect(cardAddressKey({ cep: '01310100', number: '9100' })).not.toBe(
      cardAddressKey({ cep: '01310100', number: '9101' }),
    );
  });
});
