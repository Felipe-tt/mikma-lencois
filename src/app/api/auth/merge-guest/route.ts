import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isGuestToken } from '@/lib/auth/guestAccess';
import {
  deleteUserProfile,
  findAnyOrderOf,
  getUserSnap,
  listGuestOwned,
  moveGuestToAccount,
  setCpfIfEmpty,
} from '@/lib/auth/repository.server';
import { mergeGuestSchema } from '@/lib/auth/schema';
import { mergeGuestCart } from '@/lib/cart/repository.server';
import { adminAuth } from '@/lib/firebase/admin';
import { ORDER_CPF_FIELD, moveCouponUsage } from '@/lib/orders/couponUsage';
import { cpfInOtherAccount, moveCpfOwner } from '@/lib/orders/cpfOwner';
import { cpfBlindIndex, readPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';
import { isValidCpf, onlyDigits } from '@/lib/shared/masks';

// Convidado ("comprar sem cadastro") entrou numa conta: passa o carrinho e
// os pedidos dele para a conta. A posse do convidado é provada pelo token
// dele (guardado no navegador antes do login), não por um uid solto.
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const key = `merge-guest:ip:${ip}`;
  if (!(await rateLimit(key, 10, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(key));

  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  const body = await validateBody(req, mergeGuestSchema);
  if (!body.ok) return body.response;

  let account, guest;
  try {
    account = await adminAuth.verifyIdToken(authHeader.slice(7), true);
    guest = await adminAuth.verifyIdToken(body.data.guestToken, true);
  } catch {
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
  }
  if (!isGuestToken(guest) || isGuestToken(account)) {
    return NextResponse.json({ error: 'Nada a juntar' }, { status: 400 });
  }
  if (guest.uid === account.uid) return NextResponse.json({ ok: true, merged: 0 });

  // Carrinho: passa sempre (o token do convidado prova que é o mesmo
  // navegador). Quem põe produto no carrinho sem login vira convidado na
  // hora, ainda sem e-mail, e o carrinho sumia quando a pessoa entrava na
  // conta. Soma os itens aos da conta (mesmo SKU e mesma observação viram
  // uma linha só).
  await mergeGuestCart(guest.uid, account.uid);

  // Pedidos, trocas e avaliações só com o mesmo e-mail da conta (e a conta
  // com o e-mail confirmado). Num computador compartilhado, quem entra
  // depois numa conta própria não herda as compras do convidado.
  const guestProfile = (await getUserSnap(guest.uid)).data();
  const guestEmail = guestProfile?.email;
  const accountEmail = account.email?.toLowerCase();
  if (
    !account.email_verified ||
    !accountEmail ||
    typeof guestEmail !== 'string' ||
    guestEmail.toLowerCase() !== accountEmail
  ) {
    // Convidado sem pedido: o carrinho já passou, não sobra nada dele.
    const anyOrder = await findAnyOrderOf(guest.uid);
    if (anyOrder.empty) {
      await deleteUserProfile(guest.uid);
      await adminAuth.deleteUser(guest.uid).catch(() => {});
    }
    return NextResponse.json({ ok: true, merged: 0, skipped: 'email' });
  }

  // Pedidos feitos como convidado passam a aparecer na conta, com as trocas
  // e avaliações deles (antes ficavam no convidado: o cliente não via o
  // andamento da troca na conta).
  const [orders, returns, reviews] = await listGuestOwned(guest.uid);
  // O perfil do convidado (com o CPF dele) é apagado: o CPF vai em HMAC
  // para os pedidos, senão a compra some da checagem de primeira compra
  // por CPF (a conta pode ter outro CPF ou nenhum).
  const guestCpfHash = guestCpfIndex(guestProfile);
  await moveGuestToAccount({
    guestUid: guest.uid,
    accountUid: account.uid,
    orders,
    returns,
    reviews,
    cpfField: ORDER_CPF_FIELD,
    guestCpfHash,
  });
  // Usos de cupom do convidado contam para a conta (limite por cliente).
  const codes = new Set(
    orders.docs.map(d => d.get('couponCode')).filter((c): c is string => typeof c === 'string' && c.length > 0),
  );
  for (const code of codes) await moveCouponUsage(code, guest.uid, account.uid);
  // O convidado era o dono do CPF (lib/orders/cpfOwner.ts): passa para a conta.
  if (guestCpfHash) await moveCpfOwner(guestCpfHash, guest.uid, account.uid);
  // Conta sem CPF: fica com o do convidado (o mesmo dos pedidos que acabaram
  // de passar). Sem isso a conta tinha compra paga e nenhum CPF, e o primeiro
  // CPF gravado depois podia ser qualquer um, furando a trava do CPF
  // (lib/orders/cpfLock.ts). Conta que já tem CPF fica com o dela.
  await adoptGuestCpf(account.uid, guestProfile).catch(err =>
    console.error('[merge-guest] CPF do convidado não passou (ignorado):', err),
  );
  await adminAuth.deleteUser(guest.uid).catch(() => {});

  return NextResponse.json({ ok: true, merged: orders.size });
}

/** HMAC do CPF do perfil do convidado, ou null sem CPF ou sem chave de PII. */
function guestCpfIndex(profile: Record<string, unknown> | undefined): string | null {
  if (!profile || !process.env.PII_ENCRYPTION_KEY) return null;
  if (typeof profile.cpfHash === 'string' && profile.cpfHash) return profile.cpfHash;
  try {
    const cpf = onlyDigits(readPii(profile).cpf);
    return cpf.length === 11 ? cpfBlindIndex(cpf) : null;
  } catch {
    return null;
  }
}

/**
 * Grava o CPF do convidado na conta (criptografado, com o cpfHash) só se a
 * conta ainda não tem CPF: é o mesmo caso do primeiro CPF no PUT
 * /api/user/pii, que a trava deixa passar. Relê a conta numa transação para
 * não sobrescrever um CPF gravado nesse meio tempo.
 */
async function adoptGuestCpf(accountUid: string, guestProfile: Record<string, unknown> | undefined): Promise<void> {
  if (!guestProfile || !process.env.PII_ENCRYPTION_KEY) return;
  const cpf = onlyDigits(readPii(guestProfile).cpf);
  if (!isValidCpf(cpf)) return;
  // CPF que já é de outra conta com compra paga não entra nesta.
  if (await cpfInOtherAccount(cpf, accountUid)) return;
  await setCpfIfEmpty(accountUid, cpf);
}
