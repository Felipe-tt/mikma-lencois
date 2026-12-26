import { describe, expect, it, vi } from 'vitest';

import type { Order } from '@/types';

/**
 * O e-mail de despacho lê order.delivery.carrier, gravado na compra por
 * deliveryFields com a chave da opção cotada. Cada transportadora que a
 * cotação devolve tem que chegar ao e-mail com o nome certo, nunca o
 * genérico "Transportadora".
 */
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);

const { deliveryFields } = await import('@/lib/orders/placeOrder');
const { buildShipped } = await import('./orderStatusEmails');

const CORREIOS = 'https://rastreamento.correios.com.br/app/index.php?objetos=';
const JADLOG = 'https://www.jadlog.com.br/siteInstitucional/tracking.jad?cte=';
const UBER = 'https://www.ubereats.com/orders/abc';

// Chave e rótulo como a cotação devolve (correiosContrato, Melhor Envio, Jadlog, Uber).
it.each([
  ['correios_pac', 'Correios PAC', 'Correios PAC', 'AB123456789BR', `${CORREIOS}AB123456789BR`],
  ['correios_sedex', 'Correios SEDEX', 'Correios SEDEX', 'AB123456789BR', `${CORREIOS}AB123456789BR`],
  ['jadlog_package', 'Jadlog Package', 'Jadlog Package', '12345678901234', `${JADLOG}12345678901234`],
  ['jadlog_expresso', 'Jadlog Expresso', 'Jadlog Expresso', '12345678901234', `${JADLOG}12345678901234`],
  ['uber_direct', 'Entrega expressa', 'Entrega expressa', UBER, UBER],
])('despacho por %s: e-mail com o nome e o link da transportadora', (carrier, label, carrierName, code, link) => {
  const { delivery } = deliveryFields({
    matchedShipping: { carrier, label, priceCents: 2190, estimatedDays: 5, available: true },
    uberSandbox: false,
  });
  const order = {
    id: 'abcdefgh12345678',
    userId: 'u',
    status: 'shipped',
    totalCents: 1000,
    items: [],
    payment: { method: 'pix' },
    delivery: { ...delivery, trackingCode: code },
  } as unknown as Order;
  const { html, text } = buildShipped(order, 'Ana', new Date('2026-10-16T12:00:00'));
  if (code === link) {
    // Entrega expressa: o código é o link do mapa, não um código para copiar.
    expect(html).toContain('Acompanhar a entrega no mapa');
    expect(html).not.toContain('Código de rastreio');
  } else {
    expect(html).toContain(`Código de rastreio · ${carrierName}`);
  }
  expect(html).not.toContain('Transportadora');
  expect(text).toContain(`\n${link}\n`);
});

describe('sem transportadora conhecida', () => {
  it('pedido sem carrier: texto genérico, sem link', () => {
    const order = {
      id: 'abcdefgh12345678',
      userId: 'u',
      status: 'shipped',
      totalCents: 1000,
      items: [],
      payment: { method: 'pix' },
      delivery: { trackingCode: 'AB123456789BR' },
    } as unknown as Order;
    const { html } = buildShipped(order, 'Ana');
    expect(html).toContain('Código de rastreio · transportadora');
    expect(html).not.toContain('Rastrear envio');
  });
});
