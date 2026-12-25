import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildReturnEmail, type ReturnNotice } from '@/lib/email/returnEmails';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { getSettings } from '@/lib/settings/settings';
import type { ReturnRequest } from '@/types';

type ReturnDoc = ReturnRequest & {
  reversa?: { codigoObjeto: string; validade: string };
  devolverPor?: 'correios' | 'uber' | 'loja';
  coletaUber?: { trackingUrl?: string };
  motivoRecusa?: string;
  avisos?: Partial<Record<ReturnNotice, string>>;
};

/** Qual aviso o status atual da troca pede (null = nenhum). */
export function statusNotice(d: Pick<ReturnDoc, 'status'> & { recebidaEm?: string }): ReturnNotice | null {
  // Entregue no balcão: a equipe marca no painel e o cliente recebe o "chegou".
  if (d.status === 'aprovada' && d.recebidaEm) return 'chegou';
  // Recém-registrada: confirma ao cliente que o pedido chegou.
  if (d.status === 'solicitada') return 'recebida';
  return d.status === 'aprovada' || d.status === 'recusada' || d.status === 'concluida' ? d.status : null;
}

/**
 * Manda ao cliente o e-mail da troca (recebida, aprovada, código dos Correios,
 * entregador da Uber a caminho, chegou, recusada, concluída). Uma vez por tipo: marca `avisos.<tipo>` numa
 * transação antes de enviar, então clique duplo ou duas abas não mandam
 * dois e-mails. Nunca lança; devolve o que aconteceu.
 */
export async function notifyCustomer(
  returnId: string,
  kind: ReturnNotice,
): Promise<'enviado' | 'ja-avisado' | 'sem-email' | 'erro'> {
  const ref = adminDb.collection('returns').doc(returnId);
  let claimed = false;
  try {
    const d = await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const cur = { id: snap.id, ...snap.data() } as ReturnDoc;
      if (cur.avisos?.[kind]) return null;
      tx.update(ref, { [`avisos.${kind}`]: new Date().toISOString() });
      return cur;
    });
    if (!d) return 'ja-avisado';
    claimed = true;
    const user = (await adminDb.collection('users').doc(d.userId).get()).data() as
      { email?: string; name?: string; guest?: boolean } | undefined;
    const order = (await adminDb.collection('orders').doc(d.orderId).get()).data() as
      { customerEmail?: string; customerName?: string } | undefined;
    const to = user?.email || order?.customerEmail;
    if (!to) return 'sem-email';
    const name = (user?.name || order?.customerName || d.customerName || '').split(' ')[0] || 'cliente';
    let storeAddress: string | undefined;
    if (d.devolverPor === 'loja') {
      const s = await getSettings().catch(() => null);
      storeAddress = s
        ? [`${s.storeAddress ?? ''}${s.storeNumber ? `, ${s.storeNumber}` : ''}`, s.storeNeighborhood, s.storeCity]
            .filter(Boolean)
            .join(', ')
        : undefined;
    }
    const mail = buildReturnEmail({
      kind,
      type: d.type,
      orderId: d.orderId,
      name,
      reversa: d.reversa,
      devolverPor: d.devolverPor,
      enderecoLoja: storeAddress,
      coletaUrl: d.coletaUber?.trackingUrl,
      motivoRecusa: d.motivoRecusa,
      // Convidado não tem senha: o botão já abre a troca com o acesso dele.
      link: guestOrderLink(d.orderId, d.userId, user, GUEST_EMAIL_LINK_TTL_MS, '/troca'),
    });
    await sendEmail({ to, ...mail, from: 'noreply', replyTo: CONTACT_EMAIL });
    return 'enviado';
  } catch (err) {
    console.error('[trocas] aviso ao cliente falhou', kind, err instanceof Error ? err.message : err);
    // Libera para tentar de novo no próximo clique.
    if (claimed) await ref.update({ [`avisos.${kind}`]: FieldValue.delete() }).catch(() => {});
    return 'erro';
  }
}

const WAIT_MS = 10 * 60_000;
const WINDOW_MS = 3 * 24 * 60 * 60_000;

/**
 * Trocas que ficaram sem o e-mail de "recebida": o envio falhou ou o painel
 * estava sem rede na hora. Espera 10 min (o envio normal vem logo) e não
 * olha além de 3 dias, para não mandar a confirmação de algo antigo.
 */
export function returnsWithoutConfirmation(
  returns: Array<{ id: string; createdAt?: string; avisos?: Partial<Record<ReturnNotice, string>> }>,
  now = Date.now(),
): string[] {
  return returns
    .filter(t => {
      if (t.avisos?.recebida) return false;
      const createdMs = Date.parse(t.createdAt ?? '');
      return Number.isFinite(createdMs) && now - createdMs >= WAIT_MS && now - createdMs <= WINDOW_MS;
    })
    .map(t => t.id);
}

/** Manda a confirmação que faltou (Decreto 7.962/2013, art. 5º, § 4º). Roda de hora em hora. */
export async function confirmPendingReturns(): Promise<{ enviados: number; erros: number }> {
  const snap = await adminDb.collection('returns').where('status', '==', 'solicitada').limit(100).get();
  const ids = returnsWithoutConfirmation(
    snap.docs.map(d => ({ id: d.id, ...(d.data() as Pick<ReturnDoc, 'createdAt' | 'avisos'>) })),
  );
  let sent = 0;
  let errors = 0;
  for (const id of ids) {
    const r = await notifyCustomer(id, 'recebida');
    if (r === 'enviado') sent++;
    else if (r === 'erro') errors++;
  }
  return { enviados: sent, erros: errors };
}
