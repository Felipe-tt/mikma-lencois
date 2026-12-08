import { describe, it, expect } from 'vitest';
import { cardEnv, cleanLabel, isCardId, normalizeBrand, normalizeLastFour } from './savedCards';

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
