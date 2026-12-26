import { describe, expect, it } from 'vitest';

import { actionButtonEmailHtml, deliveryStatusEmailHtml } from './templates';

describe('e-mails de ação e de entrega', () => {
  it('link alternativo em texto vem escapado no HTML', () => {
    const html = actionButtonEmailHtml({
      greetingName: 'Ana',
      introText: 'x',
      buttonLabel: 'Confirmar',
      actionUrl: 'https://mikma.com.br/confirmar-email?email=a%40b.com&token=abc',
      securityNote: 'y',
      expiryNote: 'z',
    });
    expect(html).not.toContain('&token=abc');
    expect(html).toContain('email=a%40b.com&amp;token=abc');
  });

  it('saudação da entrega escapa o nome', () => {
    const html = deliveryStatusEmailHtml({
      greetingName: '<i>Ana</i>',
      headline: 'A caminho',
      bodyText: 'ok',
      buttonLabel: 'Ver',
      actionUrl: 'https://mikma.com.br/pedidos/1',
    });
    expect(html).toContain('Olá, &lt;i&gt;Ana&lt;/i&gt;!');
  });

  it('texto da entrega, título e botão não viram HTML', () => {
    const xss = '<script>alert(1)</script><a href="https://golpe.example">x</a>';
    const html = deliveryStatusEmailHtml({
      greetingName: xss,
      headline: xss,
      bodyText: xss,
      buttonLabel: xss,
      actionUrl: 'javascript:alert(1)',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<a href="https://golpe.example">');
    expect(html).not.toContain('javascript:');
  });

  it('link alternativo em texto não vira href perigoso', () => {
    const html = actionButtonEmailHtml({
      greetingName: 'Ana',
      introText: 'x',
      buttonLabel: 'Ok',
      actionUrl: 'javascript:alert(1)',
      securityNote: 'y',
      expiryNote: 'z',
    });
    expect(html).not.toContain('href="javascript:');
  });

  it('com título, a saudação desce para o texto e o nome sai escapado', () => {
    const html = actionButtonEmailHtml({
      greetingName: '<b>Ana</b>',
      title: 'Confirme seu e-mail',
      introText: 'Confirme pelo botão abaixo.',
      buttonLabel: 'Confirmar',
      actionUrl: 'https://mikma.com.br/x',
      securityNote: 'y',
      expiryNote: 'z',
    });
    expect(html).toContain('Confirme seu e-mail</h1>');
    expect(html).toContain('Olá, <strong>&lt;b&gt;Ana&lt;/b&gt;</strong>! Confirme pelo botão abaixo.');
  });
});
