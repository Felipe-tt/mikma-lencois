import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isDeviceId } from '@/lib/auth/userDevices';
import { readJson } from '@/lib/platform/body';
import { verifyAuth, limitPerMinute } from '@/lib/platform/security';
import { pushDeviceKey, tokensToReplace } from '@/lib/push/pushTokens';
import {
  claimPushToken,
  deleteOwnPushToken,
  deletePushTokens,
  listPushTokensOf,
  ownsPushToken,
} from '@/lib/push/repository.server';
import { pushTokenSchema } from '@/lib/push/schema';
import { DEVICE_COOKIE } from '@/lib/staff/staffDevices';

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

  const parsed = pushTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
  }

  const { token } = parsed.data;
  const uid = auth.decoded.uid;

  if (parsed.data.check) return NextResponse.json({ known: await ownsPushToken(token, uid) });

  const deviceCookie = req.cookies.get(DEVICE_COOKIE)?.value;
  const device = isDeviceId(deviceCookie) ? pushDeviceKey(deviceCookie) : null;

  // Um documento por token (não por uid), o mesmo vendor pode ter o token
  // trocado ao reinstalar/limpar o navegador; guardamos por token para
  // permitir múltiplos dispositivos por vendor sem duplicar envio.
  // Token que já é de outra pessoa da equipe só muda de dono no mesmo
  // aparelho (cookie mikma_dev, HttpOnly): quem soubesse o token de um
  // colega tomava o documento e depois o apagava, e o celular dele parava
  // de receber o aviso de pedido.
  const taken = await claimPushToken({
    token,
    uid,
    role: (auth.decoded as { role?: string }).role ?? 'seller',
    device,
  });
  if (taken) {
    return NextResponse.json({ error: 'Este aparelho está cadastrado em outra conta da equipe.' }, { status: 409 });
  }

  // Tokens antigos do MESMO aparelho saem depois de salvar o novo: o token
  // velho pode continuar válido por um tempo e receber a notificação em
  // dobro. Os dos outros aparelhos da pessoa ficam (ver pushTokens.ts).
  const mineSnap = await listPushTokensOf(uid);
  const replaced = tokensToReplace(
    mineSnap.docs.map(doc => ({
      id: doc.id,
      device: typeof doc.data().device === 'string' ? doc.data().device : undefined,
      updatedAtMs: 0,
    })),
    token,
    device,
  );
  if (replaced.length > 0) {
    await deletePushTokens(replaced);
  }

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

  const parsed = pushTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
  }

  // Só permite apagar o próprio token, não deixa um vendor apagar o
  // token de outro vendor por engano/mal-intencionado.
  await deleteOwnPushToken(parsed.data.token, auth.decoded.uid);

  return NextResponse.json({ ok: true });
}
