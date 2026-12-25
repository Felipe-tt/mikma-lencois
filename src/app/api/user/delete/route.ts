import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { deleteUserReviews, deletionBlocker } from '@/lib/auth/accountDeletion';
import { forgetAuthStamp } from '@/lib/auth/authStamp';
import { forgetTrustedLogins } from '@/lib/auth/loginTicket';
import { forgetPasskeys } from '@/lib/auth/passkeys';
import {
  cancelOrderForAccountDeletion,
  deleteRestockRequestsOf,
  getUserSnap,
  listUnpaidOrdersOf,
  prepareAccountDocsDeletion,
} from '@/lib/auth/repository.server';
import { forgetUserDevices } from '@/lib/auth/userDevices';
import { accountDeletedEmail } from '@/lib/email/accountNoticeEmails';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { emailEnabled, sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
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
    const pendingOrders = await listUnpaidOrdersOf(uid);

    // Cada pedido pendente é cancelado na própria transação, relendo o
    // status, igual a /api/orders/[id]/cancel. Antes era um batch sem
    // checar: se o webhook confirmasse o pagamento no meio, o pedido pago
    // virava cancelado e a reserva era descontada duas vezes.
    let cancelledOrders = 0;
    for (const orderDoc of pendingOrders.docs) {
      try {
        const cancelled = await cancelOrderForAccountDeletion(orderDoc.ref);
        if (cancelled?.status === 'pending_payment') revalidarEstoqueDoPedido(cancelled.items);
        if (cancelled) cancelledOrders++;
        if (cancelled) {
          await releaseCouponUse(cancelled.couponCode as string | undefined, cancelled.userId as string | undefined);
        }
      } catch (err) {
        console.error('[user/delete] falha ao cancelar pedido', orderDoc.id, err);
      }
    }

    const batch = await prepareAccountDocsDeletion(uid);

    // Avaliações publicadas com o nome da pessoa. Sem derrubar a exclusão.
    await deleteUserReviews(uid).catch(err => console.error('[user/delete] falha ao apagar avaliações', err));

    // E-mail e nome da conta, lidos antes de apagá-la: limpam os avisos
    // abaixo e vão na confirmação da exclusão.
    // Só e-mail confirmado: conta criada direto no Firebase com o e-mail de
    // outra pessoa apagava os avise-me dela e mandava o aviso para ela.
    const authUser = await adminAuth.getUser(uid).catch(() => null);
    const accountEmail = authUser?.emailVerified === true ? authUser.email?.toLowerCase() : undefined;
    const profileName = (await getUserSnap(uid).catch(() => null))?.get('name') as string | undefined;

    await batch.commit();

    // Pedidos de "avise-me quando chegar" pendentes com esse e-mail. Em
    // separado e sem derrubar a exclusão: o essencial já foi apagado acima.
    if (accountEmail) {
      try {
        await deleteRestockRequestsOf(accountEmail);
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
