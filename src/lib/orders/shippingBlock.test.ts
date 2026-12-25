import { describe, it, expect } from 'vitest';

import { shippingBlockReason } from './shippingBlock';

describe('shippingBlockReason', () => {
  it('pedido segurado pelo detector não sai até liberar', () => {
    expect(shippingBlockReason({ payment: {}, risk: { hold: true } })).toMatch(/suspeito/);
    expect(shippingBlockReason({ payment: {}, risk: { hold: false, releasedBy: 'x' } })).toBeNull();
    expect(shippingBlockReason({ payment: {} })).toBeNull();
  });
  it('contestação aberta e estorno feito continuam bloqueando', () => {
    expect(shippingBlockReason({ payment: { dispute: { state: 'open' } } })).toMatch(/contestação/);
    // Contestação da cobrança em dobro não segura o pedido pago uma vez.
    expect(shippingBlockReason({ payment: { dispute: { state: 'open', chargeId: 'pix_char_dobro' } } })).toBeNull();
    expect(shippingBlockReason({ payment: { refundStatus: 'done' } })).toMatch(/estornado/);
  });
  it('peça nova de troca espera as peças antigas', () => {
    expect(shippingBlockReason({ troca: { aguardandoPecas: true } })).toMatch(/troca/);
    expect(shippingBlockReason({ troca: { aguardandoPecas: false } })).toBeNull();
  });
  it('cliente que desistiu da compra: não envia', () => {
    expect(shippingBlockReason({ payment: {}, cancelRequest: { at: '2026-11-20T15:00:00Z' } })).toMatch(/desistir/);
  });
  it('com a NF-e em produção, só sai com a nota autorizada', () => {
    expect(shippingBlockReason({ payment: {} }, { nfeProducao: true })).toMatch(/nota fiscal/);
    expect(shippingBlockReason({ payment: {}, nfe: { status: 'erro' } }, { nfeProducao: true })).toMatch(/nota fiscal/);
    expect(shippingBlockReason({ payment: {}, nfe: { status: 'autorizada' } }, { nfeProducao: true })).toBeNull();
    // Em homologação (teste), a nota de verdade ainda não existe: não segura.
    expect(shippingBlockReason({ payment: {} }, { nfeProducao: false })).toBeNull();
    expect(shippingBlockReason({ payment: {} })).toBeNull();
  });
});
