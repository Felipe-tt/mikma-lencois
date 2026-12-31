import { describe, expect, it } from 'vitest';

import { emailCta, emailHref, emailItemsTable, emailLayout, emailSection } from './layout';

const XSS = '<script>alert(1)</script><a href="https://golpe.example">clique</a>';

describe('layout dos e-mails escapa o que é texto', () => {
  it('título e eyebrow saem escapados', () => {
    const html = emailSection({ eyebrow: XSS, title: `Olá, ${XSS}!`, html: '' });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<a href="https://golpe.example">');
    expect(html).toContain('Olá, &lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('rótulo do botão sai escapado', () => {
    const html = emailCta(XSS, 'https://mikma.com.br/pedidos/1');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;a href=&quot;https://golpe.example&quot;&gt;');
  });

  it('nota do rodapé sai escapada', () => {
    const html = emailLayout('', { footerNote: XSS });
    expect(html).not.toContain('<script>');
  });

  it('link do botão só aceita http(s) e mailto', () => {
    for (const bad of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:x',
    ]) {
      expect(emailCta('Ver', bad)).toContain('href="#"');
      expect(emailCta('Ver', bad, { secondary: true })).toContain('href="#"');
    }
    expect(emailHref('https://mikma.com.br/a?x=1&y="2"')).toBe('https://mikma.com.br/a?x=1&amp;y=&quot;2&quot;');
    expect(emailHref('mailto:contato@mikma.com.br')).toBe('mailto:contato@mikma.com.br');
  });
});

describe('conta do e-mail', () => {
  const order = { items: [{ productName: 'Fronha', unitPrice: 10_000, quantity: 1 }], totalCents: 12_600 };
  const money = { productsCents: 10_000, shippingCents: 2_000 };

  it('cartão: a taxa aparece e a conta fecha com o total', () => {
    const html = emailItemsTable({ ...order, ...money, payment: { method: 'card', cardFeeCents: 600 } });
    expect(html).toContain('Taxa do cartão');
    expect(html).toMatch(/R\$\s6,00/);
  });

  it('PIX: sem linha de taxa', () => {
    const html = emailItemsTable({ ...order, ...money, totalCents: 12_000, payment: { method: 'pix' } });
    expect(html).not.toContain('Taxa do cartão');
  });
});
