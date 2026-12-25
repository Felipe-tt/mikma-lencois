import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { deleteUserReviews, deletionBlocker } from '@/lib/auth/accountDeletion';
import { forgetAuthStamp } from '@/lib/auth/authStamp';
import { forgetTrustedLogins } from '@/lib/auth/loginTicket';
import { forgetPasskeys } from '@/lib/auth/passkeys';
import { forgetUserDevices } from '@/lib/auth/userDevices';
import { accountDeletedEmail } from '@/lib/email/accountNoticeEmails';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { emailEnabled, sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { cpfDonoRef, donaDoSnap } from '@/lib/orders/cpfDono';
import { NO_RELEASE, prepareReservationRelease } from '@/lib/orders/releaseReservation';
import { deleteAllSavedCards } from '@/lib/payments/savedCards';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, tooManyRequests } from '@/lib/platform/security';
import { forgetStaffDevices } from '@/lib/staff/staffDevices';
import { hasSecondFactor } from '@/lib/staff/staffMfa';

export async function DELETE(req: NextRequest) {
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  // Equipe só apaga a própria conta com a segunda etapa nesta sessão. O
  // login com senha passa pela checagem do site e fica confiável, então
  // quem tinha só a senha de quem usa passkey apagava a conta do admin.
  const role = (decoded as { role?: unknown }).role;
  if ((role === 'seller' || role === 'admin') && !hasSecondFactor(decoded)) {
    return NextResponse.json(
      { error: 'Entre com a passkey ou o app autenticador para excluir a conta.', code: 'mfa_required' },
      { status: 403 },
    );
  }

  // Rate limit: 3 tentativas por usuário por hora (evita loop de delete/recriação)
  const key = `delete:${uid}`;
  if (!(await rateLimit(key, 3, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');
  }

  try {
    // Pedido a caminho ou troca em aberto: a conta fica até terminar.
    const blocker = await deletionBlocker(uid);
    if (blocker) return NextResponse.json({ error: blocker, blocked: true }, { status: 409 });

    // Cancela pedidos não pagos (pendentes e com PIX vencido: este último
    // ficava parado até o cron, sem o cliente que poderia pagar).
    const pendingOrders = await adminDb
      .collection('orders')
      .where('userId', '==', uid)
      .where('status', 'in', ['pending_payment', 'payment_expired'])
      .get();

    // Cada pedido pendente é cancelado na própria transação, relendo o
    // status, igual a /api/orders/[id]/cancel. Antes era um batch sem
    // checar: se o webhook confirmasse o pagamento no meio, o pedido pago
    // virava cancelado e a reserva era descontada duas vezes.
    let cancelledOrders = 0;
    for (const orderDoc of pendingOrders.docs) {
      try {
        const cancelled = await adminDb.runTransaction(async tx => {
          const snap = await tx.get(orderDoc.ref);
          const data = snap.data();
          if (!data || (data.status !== 'pending_payment' && data.status !== 'payment_expired')) return null;
          // Só pending_payment ainda tem reserva (a do PIX vencido já foi liberada).
          const release =
            data.status === 'pending_payment' ? await prepareReservationRelease(tx, data.items) : NO_RELEASE;
          const now = new Date().toISOString();
          tx.update(orderDoc.ref, {
            status: 'cancelled',
            cancelledAt: now,
            updatedAt: FieldValue.serverTimestamp(),
            timeline: FieldValue.arrayUnion({ status: 'cancelled', at: now, note: 'Conta excluída pelo cliente' }),
          });
          release();
          return data;
        });
        if (cancelled?.status === 'pending_payment') revalidarEstoqueDoPedido(cancelled.items);
        if (cancelled) cancelledOrders++;
        if (cancelled) {
          await releaseCouponUse(cancelled.couponCode as string | undefined, cancelled.userId as string | undefined);
        }
      } catch (err) {
        console.error('[user/delete] falha ao cancelar pedido', orderDoc.id, err);
      }
    }

    const batch = adminDb.batch();
    batch.delete(adminDb.doc(`users/${uid}`));
    // Link do "Montar junto", se ligado: apontava para a conta apagada.
    const shareToken = (await adminDb.doc(`carts/${uid}`).get()).data()?.share?.token as string | undefined;
    // Só se o link for mesmo desta conta: carts/{uid} é gravado pelo próprio
    // cliente, e o token ali podia ser o do link de outra pessoa.
    if (
      typeof shareToken === 'string' &&
      shareToken &&
      !shareToken.includes('/') &&
      (await adminDb.doc(`sharedCarts/${shareToken}`).get()).data()?.uid === uid
    ) {
      batch.delete(adminDb.doc(`sharedCarts/${shareToken}`));
    }
    batch.delete(adminDb.doc(`carts/${uid}`));
    batch.delete(adminDb.doc(`wishlists/${uid}`));
    // Dono do CPF (lib/orders/cpfDono.ts): sem a conta, o CPF fica livre
    // para a mesma pessoa criar outra.
    const cpfHash = (await adminDb.doc(`users/${uid}`).get()).get('cpfHash');
    if (typeof cpfHash === 'string' && cpfHash && donaDoSnap(await cpfDonoRef(cpfHash).get()) === uid) {
      batch.delete(cpfDonoRef(cpfHash));
    }
    // Tokens de notificação do painel (conta de equipe).
    const pushSnap = await adminDb.collection('pushTokens').where('uid', '==', uid).get();
    for (const d of pushSnap.docs) batch.delete(d.ref);

    const notifSnap = await adminDb.collection(`notifications/${uid}/items`).get();
    for (const d of notifSnap.docs) batch.delete(d.ref);

    // Avaliações publicadas com o nome da pessoa. Sem derrubar a exclusão.
    await deleteUserReviews(uid).catch(err => console.error('[user/delete] falha ao apagar avaliações', err));

    // E-mail e nome da conta, lidos antes de apagá-la: limpam os avisos
    // abaixo e vão na confirmação da exclusão.
    // Só e-mail confirmado: conta criada direto no Firebase com o e-mail de
    // outra pessoa apagava os avise-me dela e mandava o aviso para ela.
    const authUser = await adminAuth.getUser(uid).catch(() => null);
    const accountEmail = authUser?.emailVerified === true ? authUser.email?.toLowerCase() : undefined;
    const profileName = (
      await adminDb
        .doc(`users/${uid}`)
        .get()
        .catch(() => null)
    )?.get('name') as string | undefined;

    await batch.commit();

    // Pedidos de "avise-me quando chegar" pendentes com esse e-mail. Em
    // separado e sem derrubar a exclusão: o essencial já foi apagado acima.
    if (accountEmail) {
      try {
        const reqSnap = await adminDb.collection('restockRequests').where('email', '==', accountEmail).limit(400).get();
        if (!reqSnap.empty) {
          const b2 = adminDb.batch();
          reqSnap.docs.forEach(d => b2.delete(d.ref));
          await b2.commit();
        }
      } catch (err) {
        console.error('[user/delete] falha ao limpar avisos de estoque', err);
      }
    }

    // Revoga tokens antes de deletar, evita uso de token após exclusão
    await adminAuth.revokeRefreshTokens(uid);
    await adminAuth.deleteUser(uid);
    await forgetAuthStamp(adminDb, uid).catch(err => console.error('[user/delete] marca', err));
    await forgetTrustedLogins(adminDb, uid).catch(err => console.error('[user/delete] logins confiáveis', err));
    await forgetUserDevices(adminDb, uid).catch(err => console.error('[user/delete] aparelhos', err));
    await forgetStaffDevices(uid).catch(err => console.error('[user/delete] aparelhos da equipe', err));
    await forgetPasskeys(uid).catch(err => console.error('[user/delete] passkeys', err));
    // Cartões salvos: o cardToken cobra sem a pessoa presente, não pode sobrar.
    await deleteAllSavedCards(adminDb, uid).catch(err => console.error('[user/delete] cartões salvos', err));

    // Confirmação da exclusão (best-effort). Convidado não pediu exclusão de
    // conta nenhuma: o e-mail só vai para quem tinha cadastro.
    if (accountEmail && emailEnabled() && authUser?.providerData.length) {
      const name = String(profileName || authUser.displayName || '').split(' ')[0] || 'cliente';
      const mail = accountDeletedEmail({ name, when: new Date(), cancelledOrders });
      await sendEmail({ to: accountEmail, ...mail, from: 'noreply', replyTo: CONTACT_EMAIL }).catch(err =>
        console.error('[user/delete] confirmação por e-mail', err),
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[user/delete]', err);
    return NextResponse.json({ error: 'Não foi possível concluir agora. Tente de novo.' }, { status: 500 });
  }
}
