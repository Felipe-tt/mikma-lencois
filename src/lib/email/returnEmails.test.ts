import { describe, expect, it } from 'vitest';

import { buildReturnEmail } from './returnEmails';

const base = { type: 'troca' as const, orderId: 'ord_abc12345xyz98765', name: 'Ana' };

describe('buildReturnEmail', () => {
  it('aprovada com código: mostra o código e o prazo para postar', () => {
    const m = buildReturnEmail({
      ...base,
      kind: 'aprovada',
      reversa: { codigoObjeto: 'LR123456789BR', validade: '2026-11-26' },
    });
    expect(m.subject).toMatch(/^Troca aprovada, pedido #XYZ98765/);
    expect(m.html).toContain('LR123456789BR');
    expect(m.html).toContain('26/11');
    expect(m.text).toContain('LR123456789BR');
  });

  it('aprovada sem código: avisa que o código vem em seguida', () => {
    const m = buildReturnEmail({ ...base, kind: 'aprovada' });
    expect(m.text).toMatch(/em seguida/i);
    expect(m.html).not.toContain('Código de postagem');
  });

  it('devolução recusada e concluída usam a palavra certa', () => {
    expect(buildReturnEmail({ ...base, type: 'devolucao', kind: 'recusada' }).subject).toMatch(/sua devolução/);
    expect(buildReturnEmail({ ...base, type: 'devolucao', kind: 'concluida' }).html).toMatch(/mesmo meio de pagamento/);
  });

  it('chegou: avisa que a loja vai conferir', () => {
    const m = buildReturnEmail({ ...base, kind: 'chegou' });
    expect(m.subject).toMatch(/^Recebemos as peças da sua troca/);
    expect(m.text).toMatch(/conferir/);
  });

  it('escapa o nome do cliente', () => {
    expect(buildReturnEmail({ ...base, name: '<b>x', kind: 'concluida' }).html).not.toContain('<b>x');
  });

  it('Uber: aprovada fala do entregador, sem código dos Correios', () => {
    const m = buildReturnEmail({ ...base, kind: 'aprovada', devolverPor: 'uber' });
    expect(m.text).toMatch(/entregador da Uber/);
    expect(m.html).not.toContain('Correios');
  });

  it('coleta: leva ao rastreio da Uber', () => {
    const m = buildReturnEmail({ ...base, kind: 'coleta', devolverPor: 'uber', coletaUrl: 'https://track.uber.com/x' });
    expect(m.subject).toMatch(/^Entregador a caminho/);
    expect(m.html).toContain('https://track.uber.com/x');
    expect(m.text).toContain('https://track.uber.com/x');
  });

  it('devolução: botão diz devolução e o texto explica como o dinheiro volta', () => {
    const m = buildReturnEmail({ ...base, type: 'devolucao', kind: 'chegou' });
    expect(m.html).toContain('Acompanhar devolução');
    expect(m.html).not.toContain('Acompanhar troca');
    expect(buildReturnEmail({ ...base, type: 'devolucao', kind: 'concluida' }).text).toMatch(/mesmo meio de pagamento/);
  });

  it('loja: aprovada traz o endereço da loja', () => {
    const m = buildReturnEmail({
      ...base,
      kind: 'aprovada',
      devolverPor: 'loja',
      enderecoLoja: 'Rua Johann Ohf, 1, Blumenau',
    });
    expect(m.html).toContain('Rua Johann Ohf, 1, Blumenau');
    expect(m.html).not.toContain('Correios');
  });

  it('recusada leva o motivo da loja', () => {
    const m = buildReturnEmail({
      ...base,
      kind: 'recusada',
      motivoRecusa: 'Fora do prazo de 7 dias. Entregue em 02/11.',
    });
    expect(m.html).toContain('Fora do prazo de 7 dias');
    expect(m.text).toContain('Motivo: Fora do prazo de 7 dias');
  });

  it('encerrada sem as peças: não diz que foi recusada', () => {
    const m = buildReturnEmail({ ...base, kind: 'recusada', encerrada: true, motivoRecusa: 'O cliente desistiu.' });
    expect(m.html).toContain('Troca encerrada');
    expect(m.html).not.toContain('não conseguimos aprovar');
    expect(m.text).toContain('Motivo: O cliente desistiu.');
  });

  it('recebida: confirma na hora que o pedido chegou (Decreto 7.962, art. 5º, § 4º)', () => {
    const exchange = buildReturnEmail({ ...base, kind: 'recebida' });
    expect(exchange.subject).toMatch(/^Recebemos sua solicitação de troca, pedido #XYZ98765/);
    expect(exchange.text).toContain('Recebemos a sua solicitação de troca');
    const refundEmail = buildReturnEmail({ ...base, type: 'devolucao', kind: 'recebida' });
    expect(refundEmail.subject).toMatch(/^Recebemos sua solicitação de devolução/);
    // Devolução parcial volta por PIX no CPF: o e-mail não promete o mesmo meio de pagamento sempre.
    expect(refundEmail.html).toContain('por PIX no CPF');
  });

  it('cliente com conta: botão e texto levam à página da troca', () => {
    const m = buildReturnEmail({ ...base, kind: 'recebida' });
    expect(m.html).toContain(`/pedidos/${base.orderId}/troca"`);
    expect(m.text).toMatch(new RegExp(`/pedidos/${base.orderId}/troca$`));
  });

  it('convidado: todo aviso usa o link com acesso', () => {
    const link = `https://loja.example/pedidos/${base.orderId}/troca?acesso=abc.def`;
    for (const kind of ['recebida', 'aprovada', 'codigo', 'chegou', 'recusada', 'concluida'] as const) {
      const m = buildReturnEmail({ ...base, kind, link, reversa: { codigoObjeto: 'LR1BR', validade: '2026-11-26' } });
      expect(m.html).toContain(link);
      expect(m.text).toContain(link);
    }
  });
});
