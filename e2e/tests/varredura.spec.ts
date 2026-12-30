import { test, expect, type Page } from '@playwright/test';

import { db } from './db';
import { login, prepare, staffLogin } from './helpers';

/**
 * Abre as telas da conta do cliente e todas as do painel (seguindo os links
 * do próprio painel) atrás de erro de JavaScript, de CSP, resposta 4xx/5xx
 * do site, tela de erro e link de contato sem o 55.
 */
/** 404 que é resposta de verdade: rastreio sem eventos ainda ("pode levar até 24 h") ou envio sem código. */
const expected404 = (url: string) => url.includes('/api/tracking/');

async function visit(page: Page, baseURL: string, start: string[], follow: (path: string) => boolean, max: number) {
  const problems: string[] = [];
  let current = '';
  page.on('console', m => {
    if (m.type() === 'error' && !(m.text().includes('404') && expected404(m.location().url ?? ''))) {
      problems.push(`${current} [console] ${m.text().slice(0, 200)}`);
    }
  });
  page.on('pageerror', e => problems.push(`${current} [js] ${String(e).slice(0, 200)}`));
  page.on('response', r => {
    if (
      r.status() >= 400 &&
      r.url().startsWith(baseURL) &&
      !r.url().includes('/api/app-check') &&
      !(r.status() === 404 && expected404(r.url()))
    ) {
      problems.push(`${current} [http ${r.status()}] ${r.url().replace(baseURL, '')}`);
    }
  });
  const seen = new Set<string>();
  const queue = [...start];
  while (queue.length && seen.size < max) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    current = path;
    const res = await page.goto(path, { waitUntil: 'load' });
    if (res && res.status() >= 400) problems.push(`${path} [página ${res.status()}]`);
    // Com login, o Firestore mantém a conexão aberta: não há "rede parada".
    await page.waitForTimeout(2000);
    if (/Application error|Internal Server Error|Algo deu errado/i.test(await page.locator('body').innerText())) {
      problems.push(`${path} [tela de erro]`);
    }
    for (const href of await page.$$eval('a[href]', as => as.map(a => a.getAttribute('href') ?? ''))) {
      if (/^https:\/\/wa\.me\/(?!55|\?)/.test(href)) problems.push(`${path} [WhatsApp sem 55] ${href}`);
      const clean = href.split(/[?#]/)[0];
      if (clean.startsWith('/') && follow(clean) && !seen.has(clean) && !queue.includes(clean)) queue.push(clean);
    }
  }
  return { seen, problems };
}

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('conta do cliente sem erro', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  const { problems } = await visit(
    page,
    baseURL!,
    ['/conta', '/conta/pedidos', '/perfil', '/favoritos', '/carrinho', '/checkout'],
    () => false,
    10,
  );
  expect(problems, problems.join('\n')).toEqual([]);
});

/**
 * Um pedido de cada situação para o painel abrir. Antes a varredura pegava os
 * que os outros testes tinham deixado: dependia da ordem, e nem toda situação
 * aparecia.
 */
const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const ITEM = {
  productId: 'p3',
  productName: 'Jogo de Cama King Malha Cinza',
  sku: 'p3_v1',
  variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
  quantity: 1,
  unitPrice: 39990,
};
const PIX = { method: 'pix', txId: 'pix_char_varredura', paidAt: at(5) };
const CARD = { method: 'card', installments: 3, txId: 'card_varredura', cardBrand: 'visa', cardLastFour: '4242' };
const REVERSAL = { codigoObjeto: 'AB987654321BR', validade: at(-8), createdAt: at(1) };
const SITUATIONS: Array<{
  status: string;
  carrier: string;
  payment?: object;
  delivery?: object;
  extra?: object;
  ret?: object;
}> = [
  { status: 'pending_payment', carrier: 'correios_pac', payment: { method: 'pix', txId: 'pix_char_v1' } },
  { status: 'pending_payment', carrier: 'correios_sedex', payment: CARD },
  { status: 'payment_expired', carrier: 'correios_pac', payment: { method: 'pix', txId: 'pix_char_v2' } },
  { status: 'paid', carrier: 'correios_pac' },
  { status: 'paid', carrier: 'correios_sedex', payment: { ...CARD, paidAt: at(5) } },
  { status: 'paid', carrier: 'pickup' },
  { status: 'paid', carrier: 'uber_direct' },
  { status: 'paid', carrier: 'jadlog_package', extra: { couponCode: 'VARREDURA', couponDiscountCents: 1000 } },
  { status: 'preparing', carrier: 'correios_pac', delivery: { trackingCode: 'AA123456789BR' } },
  { status: 'preparing', carrier: 'pickup' },
  { status: 'preparing', carrier: 'uber_direct' },
  { status: 'shipped', carrier: 'correios_pac', delivery: { trackingCode: 'AA123456789BR', dispatchedAt: at(1) } },
  { status: 'shipped', carrier: 'uber_direct', delivery: { dispatchedAt: at(1) } },
  { status: 'shipped', carrier: 'manual', delivery: { dispatchedAt: at(1) } },
  { status: 'delivered', carrier: 'correios_sedex' },
  { status: 'delivered', carrier: 'pickup' },
  { status: 'cancelled', carrier: 'correios_pac', payment: { method: 'pix', txId: 'pix_char_v3' } },
  { status: 'cancelled', carrier: 'correios_pac', payment: { ...PIX, refundStatus: 'pending' } },
  { status: 'cancelled', carrier: 'correios_pac', payment: { ...PIX, refundStatus: 'done', refundedAt: at(1) } },
  {
    status: 'paid',
    carrier: 'correios_pac',
    payment: { ...CARD, paidAt: at(5), dispute: { state: 'open', at: at(1) } },
  },
  { status: 'delivered', carrier: 'correios_pac', ret: { type: 'troca', status: 'solicitada' } },
  { status: 'delivered', carrier: 'correios_pac', ret: { type: 'troca', status: 'aprovada', reversa: REVERSAL } },
  {
    status: 'delivered',
    carrier: 'correios_pac',
    ret: { type: 'devolucao', status: 'aprovada', reversa: { ...REVERSAL, postadoEm: at(1), entregueEm: at(0) } },
  },
  { status: 'delivered', carrier: 'uber_direct', ret: { type: 'troca', status: 'aprovada', devolverPor: 'uber' } },
  { status: 'delivered', carrier: 'pickup', ret: { type: 'troca', status: 'aprovada', devolverPor: 'loja' } },
  {
    status: 'delivered',
    carrier: 'correios_pac',
    ret: {
      type: 'devolucao',
      status: 'concluida',
      restocked: true,
      estorno: { status: 'feito', cents: 39990, at: at(0) },
    },
  },
  {
    status: 'delivered',
    carrier: 'correios_pac',
    ret: { type: 'devolucao', status: 'recusada', motivoRecusa: 'Peças lavadas ou com sinais de uso.' },
  },
  {
    status: 'delivered',
    carrier: 'correios_pac',
    ret: { type: 'troca', status: 'concluida', restocked: true, defeito: true },
  },
];
const orderId = (i: number) => `varredura-${String(i).padStart(2, '0')}`;

async function saveSituations() {
  const user = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const batch = db().batch();
  SITUATIONS.forEach(({ status, carrier, payment, delivery, extra, ret }, i) => {
    // Os mais novos da lista: aparecem na primeira página do painel.
    const createdAt = new Date(Date.now() + i).toISOString();
    const delivered = {
      dispatchedAt: at(3),
      deliveredAt: at(1),
      ...(carrier.startsWith('correios') ? { trackingCode: 'AA123456789BR' } : {}),
    };
    batch.set(db().collection('orders').doc(orderId(i)), {
      userId: user.id,
      customerName: 'Maria Souza',
      customerEmail: 'cliente@e2e.mikma',
      status,
      items: [ITEM],
      totalCents: 42180,
      shippingCents: 2190,
      address: user.get('address'),
      payment: payment ?? PIX,
      delivery: { carrier, priceCents: 2190, ...(status === 'delivered' ? delivered : {}), ...delivery },
      selectedShipping: { carrier, priceCents: 2190 },
      timeline: [{ status: 'pending_payment', at: createdAt }],
      createdAt,
      ...extra,
    });
    if (!ret) return;
    batch.set(db().collection('returns').doc(orderId(i)), {
      orderId: orderId(i),
      userId: user.id,
      customerName: 'Maria Souza',
      reason: 'Ficou folgado',
      items: [ITEM],
      devolverPor: 'correios',
      restocked: false,
      createdAt: at(1),
      createdBy: 'cliente',
      ...ret,
    });
  });
  await batch.commit();
}

test.afterAll(async () => {
  const batch = db().batch();
  SITUATIONS.forEach((_, i) => {
    batch.delete(db().collection('orders').doc(orderId(i)));
    batch.delete(db().collection('returns').doc(orderId(i)));
  });
  await batch.commit();
});

test('todas as telas do painel sem erro', async ({ page, baseURL }) => {
  test.setTimeout(300_000);
  await saveSituations();
  // O mapa do entregador vem de sites de terceiros: um estilo vazio no lugar.
  await page.route(/^https:\/\/(tiles\.openfreemap|tile\.openstreetmap)\.org\//, route =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: { 'access-control-allow-origin': '*' } }),
  );
  // As contas da equipe são revezadas pelos outros testes: a passkey que um
  // deles criou não está neste navegador (o login cria outra).
  await staffLogin(page, 'equipe6@e2e.mikma', 'senha-e2e-123');
  const start = [
    '/painel',
    '/painel/pedidos',
    '/painel/produtos',
    '/painel/estoque',
    '/painel/cupons',
    '/painel/mensagens',
    '/painel/relatorios',
    '/painel/trocas',
    '/painel/avaliacoes',
    '/painel/configuracoes',
    '/painel/manutencao',
    '/painel/seguranca',
  ];
  const total = start.length + SITUATIONS.length;
  const { seen, problems } = await visit(page, baseURL!, start, p => p.startsWith('/painel'), total);
  // Todas as situações abertas, e não só as que couberam no limite.
  expect(SITUATIONS.map((_, i) => orderId(i)).filter(id => !seen.has(`/painel/pedidos/${id}`))).toEqual([]);
  expect(problems, problems.join('\n')).toEqual([]);
});
