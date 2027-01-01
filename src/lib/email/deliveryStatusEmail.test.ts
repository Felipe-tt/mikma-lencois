import { beforeEach, describe, expect, it, vi } from 'vitest';

const users: Record<string, Record<string, unknown>> = {};
const sent: Array<{ to: string; text: string; html?: string }> = [];

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: (id: string) => ({ get: async () => ({ data: () => users[id] }) }) }) },
  adminAuth: {
    getUser: async () => {
      throw new Error('not found');
    },
  },
}));
vi.mock('@/lib/email/send', () => ({
  emailEnabled: () => true,
  sendEmail: async (m: { to: string; text: string; html?: string }) => {
    sent.push(m);
  },
}));

// Link de acesso do convidado é assinado com a chave de PII.
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');

const { notifyCustomerDeliveryStatus } = await import('./deliveryStatusEmail');

beforeEach(() => {
  for (const k of Object.keys(users)) delete users[k];
  sent.length = 0;
});

describe('e-mail de entrega Uber', () => {
  it('convidado recebe o link de acesso do pedido (sem senha para entrar)', async () => {
    users.g1 = { guest: true, email: 'c@x.com' };
    await notifyCustomerDeliveryStatus(
      'pedido123',
      { userId: 'g1', customerEmail: 'c@x.com', customerName: 'Cris' },
      'pickup_complete',
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/\/pedidos\/pedido123\?acesso=/);
    expect(sent[0].html).toMatch(/\/pedidos\/pedido123\?acesso=/);
  });

  it('cliente com conta recebe o link normal do pedido', async () => {
    users.u1 = { email: 'ana@x.com' };
    await notifyCustomerDeliveryStatus(
      'pedido456',
      { userId: 'u1', customerEmail: 'ana@x.com', customerName: 'Ana' },
      'delivered',
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/\/pedidos\/pedido456$/);
    expect(sent[0].text).not.toContain('acesso=');
  });

  it('cumprimenta pelo primeiro nome', async () => {
    users.u2 = { email: 'm@x.com' };
    await notifyCustomerDeliveryStatus(
      'pedido789',
      { userId: 'u2', customerEmail: 'm@x.com', customerName: 'Maria da Silva' },
      'delivered',
    );
    expect(sent[0].html).toContain('Olá, Maria!');
  });

  it('código de entrega sai em destaque no HTML e numa linha própria no texto', async () => {
    users.u3 = { email: 'b@x.com' };
    await notifyCustomerDeliveryStatus(
      'pedidoabc',
      { userId: 'u3', customerEmail: 'b@x.com', customerName: 'Bia', delivery: { pin: '4821' } },
      'pickup_complete',
    );
    expect(sent[0].html).toContain('Código de entrega');
    expect(sent[0].html).toContain('Seu pedido saiu para entrega');
    expect(sent[0].text).toContain('\nCódigo de entrega: 4821.');
  });

  it('esperando na agência: leva o código e o site dos Correios, que tem endereço e prazo', async () => {
    await notifyCustomerDeliveryStatus(
      'pedido999',
      {
        customerEmail: 'r@x.com',
        customerName: 'Rita',
        delivery: { carrier: 'correios_pac', trackingCode: 'AB123456789BR' },
      },
      'at_agency',
    );
    expect(sent[0].text).toContain('e o código AB123456789BR.');
    expect(sent[0].text).toContain('rastreamento.correios.com.br/app/index.php?objetos=AB123456789BR');
  });
});
