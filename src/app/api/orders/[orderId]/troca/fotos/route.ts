import { randomInt } from 'node:crypto';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminStorage } from '@/lib/firebase/admin';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { BodyTooLargeError, readBodyBytes } from '@/lib/platform/body';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, tooManyRequests } from '@/lib/platform/security';
import { privateFileMetadata } from '@/lib/platform/storageFiles';
import { returnWindow } from '@/lib/returns/returnRequest';
import type { Order } from '@/types';

/** Teto de cada foto (o navegador já reduz para 1600 px em JPEG). */
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
/**
 * Fotos por cliente a cada 24 h. A troca aceita até 4; o resto cobre um
 * segundo pedido no dia ou uma foto refeita. Antes o navegador gravava
 * direto no Storage, sem limite de quantidade (só o tamanho de cada uma),
 * e qualquer sessão, até anônima, podia encher o bucket por 2 dias até a
 * limpeza das fotos sem troca (lib/platform/retention.ts).
 */
const PHOTOS_PER_DAY = 12;

/**
 * POST /api/orders/[orderId]/troca/fotos?n=0..3, corpo: a foto em JPEG.
 * Só o dono de um pedido que ainda pode ser trocado envia; devolve o
 * caminho em returns/{uid}/ que vai no pedido de troca.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  const n = Number(req.nextUrl.searchParams.get('n') ?? 0);
  if (!Number.isInteger(n) || n < 0 || n > 3) return NextResponse.json({ error: 'Foto inválida.' }, { status: 400 });

  const orderSnap = await getOrderSnap(orderId);
  const order = orderSnap.data() as Order | undefined;
  if (!order || order.userId !== uid) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const window = returnWindow(order);
  if (!window.ok) return NextResponse.json({ error: window.reason }, { status: 409 });

  const key = `troca-fotos:${uid}`;
  if (!(await rateLimit(key, PHOTOS_PER_DAY, 24 * 60 * 60_000))) {
    return tooManyRequests(
      rateLimitRetryAfter(key),
      'Muitas fotos enviadas hoje. Envie o pedido sem fotos ou tente amanhã.',
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = await readBodyBytes(req, MAX_PHOTO_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return NextResponse.json({ error: 'Foto grande demais.' }, { status: 413 });
    throw err;
  }
  // JPEG de verdade (FF D8 FF), como o navegador regrava: nada de HTML ou
  // SVG servido do domínio do Storage com cara de foto.
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return NextResponse.json({ error: 'Foto inválida. Envie de novo.' }, { status: 400 });
  }

  const path = `returns/${uid}/${Date.now()}${randomInt(100, 1000)}_${n}.jpg`;
  await adminStorage
    .bucket()
    .file(path)
    .save(Buffer.from(bytes), {
      resumable: false,
      // Token do Firebase Storage: o painel e o cliente abrem a foto pelo SDK
      // (getDownloadURL), sempre com as regras do storage.rules valendo.
      metadata: { contentType: 'image/jpeg', metadata: privateFileMetadata() },
    });
  return NextResponse.json({ path });
}
