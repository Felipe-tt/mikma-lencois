import { createHmac } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const secrets: { prod?: string; sandbox?: string } = {};
vi.mock('@/lib/uber-direct', () => ({
  uberDirectWebhookSecret: (sandbox: boolean) => (sandbox ? secrets.sandbox : secrets.prod),
  uberPincode: () => undefined,
  uberReturnId: () => undefined,
}));
const applyUberStatus = vi.fn(async (..._a: unknown[]) => {});
const recordUberRefund = vi.fn(async (..._a: unknown[]) => {});
const applyUberReturnStatus = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/uberDeliverySync', () => ({
  applyUberStatus,
  recordUberRefund,
  applyUberReturnStatus,
  courierUpdate: () => ({ 'delivery.courierName': 'João' }),
  ensureRoutePoints: vi.fn(async () => {}),
  gravarLigacaoEntregador: vi.fn(async () => {}),
  markCourierImminent: vi.fn(async () => {}),
}));
const aplicarStatusColeta = vi.fn(async (..._a: unknown[]) => false);
vi.mock('@/lib/returns/coletaUber', () => ({ aplicarStatusColeta }));
const { POST } = await import('./route');

function hook(body: unknown, { secret = 'seg-prod', signature }: { secret?: string; signature?: string } = {}) {
  const raw = JSON.stringify(body);
  const sig = signature ?? createHmac('sha256', secret).update(raw).digest('hex');
  return POST(
    new NextRequest('https://mikma.com.br/api/shipping/uber-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-uber-signature': sig },
      body: raw,
    }),
  );
}

const status = (deliveryId: string, s = 'pickup_complete', extra: Record<string, unknown> = {}) => ({
  kind: 'event.delivery_status',
  delivery_id: deliveryId,
  data: { id: deliveryId, status: s },
  ...extra,
});

describe('POST /api/shipping/uber-webhook', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    secrets.prod = 'seg-prod';
    secrets.sandbox = 'seg-teste';
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', delivery: { uberDirectDeliveryId: 'del_1' } });
  });

  it('sem assinatura: 401', async () => {
    expect((await hook(status('del_1'), { signature: '' })).status).toBe(401);
    expect(applyUberStatus).not.toHaveBeenCalled();
  });

  it('assinatura com outro segredo: 401', async () => {
    expect((await hook(status('del_1'), { secret: 'outro' })).status).toBe(401);
    expect(applyUberStatus).not.toHaveBeenCalled();
  });

  it('sem segredo configurado: recusa tudo', async () => {
    secrets.prod = undefined;
    secrets.sandbox = undefined;
    expect((await hook(status('del_1'), { secret: '' })).status).toBe(401);
  });

  it('assinado mas fora do formato: 400', async () => {
    expect((await hook({ kind: 'event.delivery_status', live_mode: 'sim' })).status).toBe(400);
  });

  it('status da corrida: atualiza o pedido certo', async () => {
    expect((await hook(status('del_1'))).status).toBe(200);
    const [ref, id, s] = applyUberStatus.mock.calls[0] as [{ path: string }, string, string];
    expect([ref.path, id, s]).toEqual(['orders/pedido1', 'del_1', 'pickup_complete']);
  });

  it('segredo do app de teste também vale (com o prefixo sha256=)', async () => {
    const body = status('del_1', 'pickup_complete', { live_mode: false });
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'shipped',
      delivery: { uberDirectDeliveryId: 'del_1', uberSandbox: true },
    });
    const sig = 'sha256=' + createHmac('sha256', 'seg-teste').update(JSON.stringify(body)).digest('hex');
    expect((await hook(body, { signature: sig })).status).toBe(200);
    expect(applyUberStatus).toHaveBeenCalledTimes(1);
  });

  it('evento de teste para corrida de produção: ignorado', async () => {
    expect((await hook(status('del_1', 'delivered', { live_mode: false }))).status).toBe(200);
    expect(applyUberStatus).not.toHaveBeenCalled();
  });

  it('pedido de reembolso da Uber: registra', async () => {
    await hook({ kind: 'event.refund_request', delivery_id: 'del_1', data: { id: 'del_1', total: 1200 } });
    expect(recordUberRefund).toHaveBeenCalledTimes(1);
  });

  it('posição do entregador: grava no pedido', async () => {
    await hook({
      kind: 'event.courier_update',
      delivery_id: 'del_1',
      location: { lat: -26.9, lng: -49.0 },
      data: { courier: { name: 'João' } },
    });
    expect(read('orders/pedido1')).toMatchObject({ delivery: { courierName: 'João' } });
  });

  it('corrida desconhecida: 200 sem mexer em nada (procura coleta de troca)', async () => {
    expect((await hook(status('del_x'))).status).toBe(200);
    expect(applyUberStatus).not.toHaveBeenCalled();
    expect(aplicarStatusColeta).toHaveBeenCalledWith('del_x', 'pickup_complete', undefined);
  });

  it('corrida de volta (ret_): aplica o status da volta', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'shipped',
      delivery: { uberDirectDeliveryId: 'del_1', uberReturn: { id: 'ret_1' } },
    });
    await hook(status('ret_1', 'returned'));
    expect(applyUberReturnStatus.mock.calls[0].slice(1, 3)).toEqual(['ret_1', 'returned']);
  });

  it('id numérico (resource_id): responde 200 em vez de quebrar', async () => {
    expect((await hook({ kind: 'event.delivery_status', resource_id: 12345, status: 'pickup' })).status).toBe(200);
    expect(aplicarStatusColeta).toHaveBeenCalledWith('12345', 'pickup', undefined);
  });
});
