import { describe, it, expect } from 'vitest';

import { buildDuplicateRefunded, buildRefunded } from './orderStatusEmails';

describe('buildRefunded', () => {
  it('avisa o valor devolvido e como ele volta, por meio de pagamento', () => {
    const card = buildRefunded({ id: 'ord_abcdef1234567890', totalCents: 25990 }, 'Ana', 'card');
    expect(card.subject).toContain('estornado');
    expect(card.text).toContain('R$');
    expect(card.text).toContain('259,90');
    expect(card.text).toContain('fatura');
    expect(buildRefunded({ id: 'ord_x', totalCents: 100 }, 'Ana', 'pix').text).toContain('PIX');
    expect(buildRefunded({ id: 'ord_x', totalCents: 100 }, 'Ana', 'outro').text).toContain('direto para você');
    const cpf = buildRefunded({ id: 'ord_x', totalCents: 100 }, 'Ana', 'cpf').text;
    expect(cpf).toContain('chave CPF');
    expect(cpf).not.toContain('fatura');
  });
  it('escapa o nome no HTML', () => {
    expect(buildRefunded({ id: 'ord_x', totalCents: 100 }, '<b>x</b>', 'pix').html).not.toContain('<b>x</b>');
  });
});

describe('buildDuplicateRefunded', () => {
  it('diz quanto voltou e que o pedido segue confirmado', () => {
    const pix = buildDuplicateRefunded({ id: 'ord_abcdef1234567890' }, 'Ana', 'pix', 25990);
    expect(pix.subject).toContain('pagamento duplicado');
    expect(pix.text).toContain('259,90');
    expect(pix.text).toContain('PIX');
    expect(pix.text).toContain('continua confirmado');
    expect(pix.text).not.toMatch(/estornado|cancelado/);
  });
  it('sem o valor guardado, não inventa um', () => {
    const card = buildDuplicateRefunded({ id: 'ord_x' }, 'Ana', 'card');
    expect(card.text).toContain('o pagamento feito a mais');
    expect(card.text).not.toContain('R$');
    expect(card.text).toContain('fatura');
  });
  it('escapa o nome no HTML', () => {
    expect(buildDuplicateRefunded({ id: 'ord_x' }, '<b>x</b>', 'pix').html).not.toContain('<b>x</b>');
  });
});
