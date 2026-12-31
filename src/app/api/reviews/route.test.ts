import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { publicReviewId } from '@/lib/catalog/reviews';
import { rateLimit } from '@/lib/platform/rateLimit';
import { apiReq, read, resetDb, seed, paths } from '@/test/fakeFirestore';

import { DELETE, PATCH, POST, PUT } from './route';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const push = vi.fn(async (_: unknown) => {});
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: (p: unknown) => push(p) }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...a: unknown[]) => revalidateTag(...a) }));

const post = (body: unknown, token: string | null = 'cliente') => POST(apiReq('/api/reviews', { token, body }));
const del = (id: string | null, token: string | null = 'vendedor') =>
  DELETE(apiReq(`/api/reviews${id === null ? '' : `?id=${encodeURIComponent(id)}`}`, { method: 'DELETE', token }));

const valid = { orderId: 'pedido1', productId: 'lencol1', rating: 5, comment: 'Muito bom' };

describe('POST /api/reviews', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockResolvedValue(true);
    revalidateTag.mockClear();
    push.mockClear();
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'delivered',
      items: [{ productId: 'lencol1', productName: 'Lençol Casal' }, { productId: 'fronha1' }],
    });
  });

  it('sem login: 401', async () => {
    expect((await post(valid, null)).status).toBe(401);
    expect(paths('reviews/')).toEqual([]);
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await post(valid)).status).toBe(403);
    expect(paths('reviews/')).toEqual([]);
  });

  it('pedido de outra pessoa: 403', async () => {
    expect((await post(valid, 'outro')).status).toBe(403);
    expect(paths('reviews/')).toEqual([]);
  });

  it.each([
    [{ ...valid, rating: 0 }],
    [{ ...valid, rating: 6 }],
    [{ ...valid, rating: 4.5 }],
    [{ ...valid, orderId: '' }],
    [{ ...valid, comment: 'x'.repeat(1001) }],
    [{ productId: 'lencol1', rating: 5 }],
  ])('dados inválidos: 400 (%j)', async body => {
    expect((await post(body)).status).toBe(400);
  });

  it('pedido ainda não entregue: 400', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', items: [{ productId: 'lencol1' }] });
    expect((await post(valid)).status).toBe(400);
    expect(paths('reviews/')).toEqual([]);
  });

  it('produto que não está no pedido: 400', async () => {
    expect((await post({ ...valid, productId: 'edredom9' })).status).toBe(400);
  });

  it('pedido inexistente: 404', async () => {
    expect((await post({ ...valid, orderId: 'nada' })).status).toBe(404);
  });

  it('cria com id fixo por pedido e produto, nome curto e id público', async () => {
    const res = await post(valid);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({ id: publicReviewId('pedido1_lencol1'), userName: 'Maria S.' });
    expect(read('reviews/pedido1_lencol1')).toMatchObject({
      productId: 'lencol1',
      orderId: 'pedido1',
      userId: 'cliente1',
      userName: 'Maria S.',
      rating: 5,
      comment: 'Muito bom',
    });
    expect(revalidateTag).toHaveBeenCalledWith('avaliacoes-lencol1', { expire: 0 });
  });

  it('avisa a equipe no sino e no celular, sem o texto do cliente', async () => {
    expect((await post(valid)).status).toBe(201);
    const [notice] = paths('notifications/seller/items/');
    expect(read(notice)).toMatchObject({
      type: 'new_review',
      message: 'Nova avaliação: Lençol Casal, 5 estrelas',
      url: '/painel/avaliacoes',
      read: false,
    });
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'Lençol Casal, 5 estrelas', url: '/painel/avaliacoes' }),
    );
    expect(JSON.stringify([read(notice), push.mock.calls])).not.toContain('Muito bom');
    // Repetida não avisa de novo.
    await post(valid);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('falha no aviso não derruba a avaliação', async () => {
    push.mockRejectedValueOnce(new Error('push fora do ar'));
    expect((await post(valid)).status).toBe(201);
    expect(paths('reviews/')).toHaveLength(1);
  });

  it('segunda avaliação do mesmo produto no mesmo pedido: 409', async () => {
    expect((await post(valid)).status).toBe(201);
    const again = await post({ ...valid, rating: 1 });
    expect(again.status).toBe(409);
    expect(read('reviews/pedido1_lencol1')?.rating).toBe(5);
  });

  it('outro produto do mesmo pedido pode ser avaliado', async () => {
    expect((await post(valid)).status).toBe(201);
    expect((await post({ ...valid, productId: 'fronha1' })).status).toBe(201);
  });

  it('token sem nome: usa o nome do perfil', async () => {
    seed('orders/pedido2', { userId: 'cliente2', status: 'delivered', items: [{ productId: 'lencol1' }] });
    seed('users/cliente2', { name: 'João Pereira' });
    const res = await post({ ...valid, orderId: 'pedido2' }, 'outro');
    expect((await res.json()).userName).toBe('João P.');
  });

  it('passou do limite: 429 sem gravar', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await post(valid)).status).toBe(429);
    expect(paths('reviews/')).toEqual([]);
  });
});

describe('PUT /api/reviews', () => {
  const put = (body: unknown, token: string | null = 'cliente') =>
    PUT(apiReq('/api/reviews', { method: 'PUT', token, body }));
  const reply = { text: 'Obrigada!', at: '2026-12-01T12:00:00Z' };

  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockResolvedValue(true);
    revalidateTag.mockClear();
    push.mockClear();
    seed('orders/pedido1', { userId: 'cliente1', items: [{ productId: 'lencol1', productName: 'Lençol Casal' }] });
    seed('reviews/pedido1_lencol1', { ...valid, rating: 2, userId: 'cliente1', userName: 'Maria S.', reply });
  });

  it('muda nota e comentário, guarda a resposta da loja e avisa a equipe', async () => {
    const res = await put({ ...valid, rating: 4, comment: 'Trocaram e ficou ótimo' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: publicReviewId('pedido1_lencol1') });
    expect(read('reviews/pedido1_lencol1')).toMatchObject({
      rating: 4,
      comment: 'Trocaram e ficou ótimo',
      userName: 'Maria S.',
      reply,
      editedAt: expect.any(String),
    });
    expect(revalidateTag).toHaveBeenCalledWith('avaliacoes-lencol1', { expire: 0 });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ title: 'Avaliação mudada' }));
  });

  it('sem mudança: não marca como editada nem avisa', async () => {
    expect((await put({ ...valid, rating: 2 })).status).toBe(200);
    expect(read('reviews/pedido1_lencol1')).not.toHaveProperty('editedAt');
    expect(push).not.toHaveBeenCalled();
  });

  it('sem login 401, sem a checagem do site 403, de outra pessoa 404', async () => {
    expect((await put(valid, null)).status).toBe(401);
    expect((await put(valid, 'outro')).status).toBe(404);
    trusted = false;
    expect((await put(valid)).status).toBe(403);
    expect(read('reviews/pedido1_lencol1')).toMatchObject({ rating: 2 });
  });

  it('nota inválida 400, avaliação que não existe 404, limite 429', async () => {
    expect((await put({ ...valid, rating: 9 })).status).toBe(400);
    expect((await put({ ...valid, productId: 'fronha1' })).status).toBe(404);
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await put(valid)).status).toBe(429);
  });
});

describe('PATCH /api/reviews', () => {
  const patch = (text: unknown, token: string | null = 'vendedor', id = 'pedido1_lencol1') =>
    PATCH(apiReq(`/api/reviews?id=${id}`, { method: 'PATCH', token, body: { text } }));
  const saved = () => read('reviews/pedido1_lencol1') as { reply?: { text: string; at: string }; rating: number };

  beforeEach(() => {
    resetDb();
    revalidateTag.mockClear();
    seed('reviews/pedido1_lencol1', { productId: 'lencol1', rating: 2, comment: 'Encolheu' });
  });

  it.each([
    [null, 401],
    ['cliente', 403],
    ['vendedor-sem-2fa', 403],
  ])('só a equipe com a segunda etapa responde (%s): %i', async (token, status) => {
    expect((await patch('Oi', token)).status).toBe(status);
    expect(saved().reply).toBeUndefined();
  });

  it('grava a resposta sem mexer na avaliação e revalida a página do produto', async () => {
    expect((await patch('  Fale com a gente pelo WhatsApp.  ')).status).toBe(200);
    expect(saved()).toMatchObject({
      rating: 2,
      comment: 'Encolheu',
      reply: { text: 'Fale com a gente pelo WhatsApp.' },
    });
    expect(revalidateTag).toHaveBeenCalledWith('avaliacoes-lencol1', { expire: 0 });
  });

  it('texto vazio apaga a resposta', async () => {
    await patch('Obrigada!');
    expect((await patch('   ')).status).toBe(200);
    expect(saved().reply).toBeUndefined();
  });

  it('texto grande demais ou que não é texto: 400', async () => {
    expect((await patch('x'.repeat(601))).status).toBe(400);
    expect((await patch({ a: 1 })).status).toBe(400);
    expect(saved().reply).toBeUndefined();
  });

  it('avaliação que não existe: 404', async () => {
    expect((await patch('Oi', 'vendedor', 'outra')).status).toBe(404);
  });
});

describe('DELETE /api/reviews', () => {
  beforeEach(() => {
    resetDb();
    revalidateTag.mockClear();
    seed('reviews/pedido1_lencol1', { productId: 'lencol1', rating: 1 });
  });

  it('sem login: 401', async () => {
    expect((await del('pedido1_lencol1', null)).status).toBe(401);
  });

  it('cliente não apaga avaliação: 403', async () => {
    expect((await del('pedido1_lencol1', 'cliente')).status).toBe(403);
    expect(read('reviews/pedido1_lencol1')).toBeDefined();
  });

  it('equipe sem a segunda etapa: 403', async () => {
    expect((await del('pedido1_lencol1', 'vendedor-sem-2fa')).status).toBe(403);
    expect(read('reviews/pedido1_lencol1')).toBeDefined();
  });

  it('sem id: 400', async () => {
    expect((await del(null)).status).toBe(400);
  });

  it.each(['a/b', 'reviews/pedido1_lencol1', '.', '..', '__x__'])('id inválido (%s): 400', async id => {
    expect((await del(id)).status).toBe(400);
    expect(read('reviews/pedido1_lencol1')).toBeDefined();
  });

  it('id que não existe: 404', async () => {
    expect((await del('outra')).status).toBe(404);
  });

  it('equipe apaga e a página do produto é revalidada', async () => {
    const res = await del('pedido1_lencol1');
    expect(res.status).toBe(200);
    expect(read('reviews/pedido1_lencol1')).toBeUndefined();
    expect(revalidateTag).toHaveBeenCalledWith('avaliacoes-lencol1', { expire: 0 });
  });
});
