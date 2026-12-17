import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAuth, limitPerMinute } from '@/lib/security';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { readJson } from '@/lib/body';
import { DEVICE_COOKIE } from '@/lib/staffDevices';
import { isDeviceId } from '@/lib/userDevices';
import { pushDeviceKey, tokensToReplace } from '@/lib/push/pushTokens';

const saveSchema = z.object({
  token: z.string().min(20).max(4096),
});

const deleteSchema = z.object({
  token: z.string().min(20).max(4096),
});

// Só seller/admin podem se cadastrar para push, essa notificação é
// exclusivamente para o vendor, nunca para o comprador.
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const limited = await limitPerMinute(req, 'push-token', auth.decoded.uid, 15);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
  }

  const { token } = parsed.data;
  const uid = auth.decoded.uid;

  // Tokens antigos do MESMO aparelho saem antes de salvar o novo: o token
  // velho pode continuar válido por um tempo e receber a notificação em
  // dobro. Os dos outros aparelhos da pessoa ficam (ver pushTokens.ts).
  const deviceCookie = req.cookies.get(DEVICE_COOKIE)?.value;
  const device = isDeviceId(deviceCookie) ? pushDeviceKey(deviceCookie) : null;
  const mineSnap = await adminDb
    .collection('pushTokens')
    .where('uid', '==', uid)
    .get();
  const replaced = tokensToReplace(mineSnap.docs.map((doc) => ({
    id: doc.id,
    device: typeof doc.data().device === 'string' ? doc.data().device : undefined,
    updatedAtMs: 0,
  })), token, device);
  if (replaced.length > 0) {
    const batch = adminDb.batch();
    for (const id of replaced) batch.delete(adminDb.collection('pushTokens').doc(id));
    await batch.commit();
  }

  // Um documento por token (não por uid), o mesmo vendor pode ter o token
  // trocado ao reinstalar/limpar o navegador; guardamos por token para
  // permitir múltiplos dispositivos por vendor sem duplicar envio.
  await adminDb.collection('pushTokens').doc(token).set({
    uid,
    role: (auth.decoded as { role?: string }).role ?? 'seller',
    token,
    ...(device ? { device } : {}),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  return NextResponse.json({ ok: true });
}

// Remove o token (usado quando o vendor desativa notificações ou faz logout)
export async function DELETE(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const limited = await limitPerMinute(req, 'push-token-del', auth.decoded.uid, 15);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
  }

  const doc = await adminDb.collection('pushTokens').doc(parsed.data.token).get();
  // Só permite apagar o próprio token, não deixa um vendor apagar o
  // token de outro vendor por engano/mal-intencionado.
  if (doc.exists && doc.data()?.uid === auth.decoded.uid) {
    await doc.ref.delete();
  }

  return NextResponse.json({ ok: true });
}
