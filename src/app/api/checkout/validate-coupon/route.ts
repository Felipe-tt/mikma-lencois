import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb, adminAuth } from '@/lib/firebase/admin';
import { couponCustomerUsage } from '@/lib/orders/couponUsage';
import { validateCoupon } from '@/lib/payments/orderPricing';
import { readJson } from '@/lib/platform/body';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/platform/security';
import type { Coupon } from '@/types';

const schema = z.object({
  code: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[A-Z0-9_-]+$/i),
  orderCents: z.number().int().positive().max(10_000_000), // max R$ 100.000
});

export async function POST(req: NextRequest) {
  // Require authentication, prevent unauthenticated coupon enumeration
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1], true)).uid; // checkRevoked
  } catch {
    return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
  }

  // Por IP e por conta, e um teto geral: impede adivinhar códigos de cupom
  // em massa (contas anônimas são de graça, então só o IP não segura).
  const ip = getClientIp(req);
  if (
    !(await rateLimit(`coupon:${ip}`, 20, 10 * 60 * 1000)) ||
    !(await rateLimit(`coupon:uid:${uid}`, 10, 10 * 60 * 1000)) ||
    !(await rateLimit('coupon:global', 300, 60 * 60 * 1000))
  ) {
    return tooManyRequests(rateLimitRetryAfter(`coupon:${ip}`), 'Muitas tentativas. Aguarde alguns minutos.');
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'Requisição inválida' }, { status: 400 });
  }
  try {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Requisição inválida' }, { status: 400 });
    }

    const { code, orderCents } = parsed.data;

    const upper = code.toUpperCase();
    const snap = await adminDb.collection('coupons').doc(upper).get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Cupom não encontrado' }, { status: 404 });
    }

    const coupon = snap.data() as Coupon;
    // Mesma regra do pagamento, com os usos deste cliente (limite por
    // cliente e primeira compra): o aviso aparece já no carrinho.
    const usage = await couponCustomerUsage(upper, uid);
    const result = validateCoupon(coupon, orderCents, new Date(), usage);
    if (!result.valid) {
      return NextResponse.json({ error: result.reason }, { status: 400 });
    }

    return NextResponse.json({ discountCents: result.discountCents });
  } catch {
    // JSON malformado já sai como 400 acima; aqui é falha do servidor, e o
    // carrinho não deve descartar o cupom por isso.
    return NextResponse.json({ error: 'Não deu para verificar o cupom agora.' }, { status: 500 });
  }
}
