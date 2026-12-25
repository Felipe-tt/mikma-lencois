import { describe, expect, it } from 'vitest';

import { couponValueToSave, formatCouponAmount, parseCouponAmount, tidyCouponAmount } from './couponAmount';

describe('parseCouponAmount', () => {
  it('aceita vírgula e ponto como decimal', () => {
    expect(parseCouponAmount('10,5')).toBe(10.5);
    expect(parseCouponAmount('10.5')).toBe(10.5);
    expect(parseCouponAmount('20')).toBe(20);
    expect(parseCouponAmount('0,99')).toBe(0.99);
  });
  it('ignora R$, % e espaços', () => {
    expect(parseCouponAmount('R$ 20,00')).toBe(20);
    expect(parseCouponAmount('15 %')).toBe(15);
  });
  it('lê milhar no padrão brasileiro', () => {
    expect(parseCouponAmount('1.000')).toBe(1000);
    expect(parseCouponAmount('1.299,90')).toBe(1299.9);
  });
  it('NaN para vazio ou texto que não é número', () => {
    expect(parseCouponAmount('')).toBeNaN();
    expect(parseCouponAmount('dez')).toBeNaN();
    expect(parseCouponAmount('10,5,1')).toBeNaN();
    expect(parseCouponAmount('10,555')).toBeNaN();
  });
});

describe('formatCouponAmount', () => {
  it('R$ com centavos quando há fração', () => {
    expect(formatCouponAmount(10.5, 'fixed')).toBe('10,50');
    expect(formatCouponAmount(20, 'fixed')).toBe('20');
    expect(formatCouponAmount(1500, 'fixed')).toBe('1500');
  });
  it('porcentagem sem zeros sobrando', () => {
    expect(formatCouponAmount(10.5, 'percent')).toBe('10,5');
    expect(formatCouponAmount(10, 'percent')).toBe('10');
  });
});

describe('tidyCouponAmount', () => {
  it('arruma o que deu para ler', () => {
    expect(tidyCouponAmount('10.5', 'fixed')).toBe('10,50');
    expect(tidyCouponAmount('10,50', 'percent')).toBe('10,5');
  });
  it('mantém o texto quando não dá para ler (o erro aparece ao salvar)', () => {
    expect(tidyCouponAmount('abc', 'fixed')).toBe('abc');
    expect(tidyCouponAmount('', 'percent')).toBe('');
  });
});

describe('couponValueToSave', () => {
  it('mesmo formato de antes: % como número, R$ em centavos', () => {
    expect(couponValueToSave(10.5, 'percent')).toBe(10.5);
    expect(couponValueToSave(10.5, 'fixed')).toBe(1050);
    expect(couponValueToSave(0.29, 'fixed')).toBe(29);
  });
});
