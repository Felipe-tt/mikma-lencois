import { describe, expect, it } from 'vitest';

import { accountDeletedEmail, passwordChangedEmail } from './accountNoticeEmails';

// 17/12/2026 02:30 UTC = 16/12 23:30 em Brasília.
const when = new Date('2026-12-17T02:30:00Z');

describe('aviso de senha trocada', () => {
  it('mostra a hora de Brasília, escapa o nome e tem versão em texto', () => {
    const m = passwordChangedEmail({ name: '<b>Ana</b>', when });
    expect(m.subject).toBe('Sua senha foi alterada | Mikma Lençóis');
    expect(m.html).toContain('16/12/2026, 23:30');
    expect(m.html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(m.html).not.toContain('<b>Ana</b>');
    expect(m.text).toContain('16/12/2026, 23:30 (horário de Brasília)');
    expect(m.text).toContain('Não foi você?');
  });
});

describe('confirmação de conta excluída', () => {
  it('diz quantos pedidos não pagos foram cancelados', () => {
    expect(accountDeletedEmail({ name: 'Ana', when, cancelledOrders: 0 }).text).not.toContain('cancelad');
    expect(accountDeletedEmail({ name: 'Ana', when, cancelledOrders: 1 }).text).toContain(
      'O pedido que ainda não tinha sido pago foi cancelado',
    );
    expect(accountDeletedEmail({ name: 'Ana', when, cancelledOrders: 2 }).text).toContain('Os 2 pedidos');
  });

  it('escapa o nome e não cita o meio de pagamento', () => {
    const m = accountDeletedEmail({ name: 'Ana <script>', when, cancelledOrders: 0 });
    expect(m.subject).toBe('Sua conta foi excluída | Mikma Lençóis');
    expect(m.html).not.toContain('<script>');
    expect(`${m.html}${m.text}`.toLowerCase()).not.toContain('abacate');
  });
});
