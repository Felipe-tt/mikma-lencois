import { describe, expect, it } from 'vitest';

import { actionButtonEmailHtml, deliveryStatusEmailHtml } from './email-templates';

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
});
