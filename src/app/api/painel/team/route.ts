import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { restampAccount } from '@/lib/auth/authStamp';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { requireAdmin, validateBody, limitPerMinute } from '@/lib/platform/security';
import { listTeam, markStaffRevoked, removeTeamMember, saveTeamMember } from '@/lib/staff/repository.server';
import { forgetStaffDevices } from '@/lib/staff/staffDevices';

import { addMemberSchema, removeMemberSchema } from './schema';

// IMPORTANTE: só 'admin' pode gerenciar a equipe, não 'seller'.
// Se qualquer seller pudesse promover outros sellers, uma única conta
// de seller comprometida (senha vazada, sessão roubada) viraria uma
// porta pra criar contas ilimitadas com acesso ao painel. Restringir a
// admin mantém a superfície de escalonamento de privilégio pequena e
// auditável, só quem já é admin pode conceder mais acesso (requireAdmin).

/** Lista quem hoje tem acesso ao painel (seller/admin). Só pra exibição, a
 *  autorização de verdade em cada rota sempre vem do custom claim do token,
 *  nunca deste documento Firestore. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const snap = await listTeam();
  const members = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
  return NextResponse.json({ members });
}

/** Promove uma conta já cadastrada (login prévio) a seller ou admin. */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const limited = await limitPerMinute(
    req,
    'team-add',
    admin.uid,
    10,
    'Muitas tentativas. Tente novamente em alguns minutos.',
  );
  if (limited) return limited;

  const parsedBody = await validateBody(req, addMemberSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const { email, role } = parsedBody.data;

  let targetUser;
  try {
    targetUser = await adminAuth.getUserByEmail(email);
  } catch {
    return NextResponse.json(
      {
        error:
          'Essa conta ainda não existe. A pessoa precisa criar uma conta (ou fazer login) no site antes de ser adicionada à equipe.',
      },
      { status: 404 },
    );
  }

  // Promoção só pra conta com e-mail confirmado: qualquer um pode criar uma
  // conta com o e-mail de um futuro funcionário antes dele; sem essa checagem,
  // o admin promovia o impostor.
  if (!targetUser.emailVerified) {
    return NextResponse.json(
      {
        error:
          'Essa conta ainda não confirmou o e-mail. Peça para a pessoa confirmar o e-mail (link enviado no cadastro) e tente de novo.',
      },
      { status: 409 },
    );
  }

  // O DELETE já impedia o admin de se remover; aqui impedia não: um admin
  // podia se rebaixar e ficar sem acesso à equipe.
  if (targetUser.uid === admin.uid && role !== 'admin') {
    return NextResponse.json({ error: 'Você não pode tirar seu próprio acesso de admin.' }, { status: 400 });
  }

  // Preserva outros custom claims que eventualmente existam, só troca a role.
  const existingClaims = (targetUser.customClaims ?? {}) as Record<string, unknown>;
  await adminAuth.setCustomUserClaims(targetUser.uid, { ...existingClaims, role });

  // Admin rebaixado a vendedor: a API já recusa o token antigo (checkRevoked),
  // mas as regras do banco só sabem do papel pelo token, que vale até 1h. A
  // marca faz o banco recusar todo token de login anterior a ela. Vem antes
  // de encerrar as sessões: o login seguinte (já com o papel novo) fica
  // sempre depois dela. A marca nunca é apagada: ela só barra login antigo.
  // Antes, quem voltava ou era "adicionado" de novo perdia a marca, e o token
  // de antes da saída (admin removido que voltou como vendedor, ou admin
  // rebaixado salvo de novo como vendedor) voltava a ser admin no banco por
  // até 1h.
  if (existingClaims.role === 'admin' && role !== 'admin') {
    await markStaffRevoked(targetUser.uid, { at: FieldValue.serverTimestamp(), by: admin.uid, demotedTo: role });
  }

  // Revoga tokens antigos: a próxima requisição do usuário força refresh
  // e já vem com a role nova, sem isso a promoção só valeria depois que
  // o token dele expirasse sozinho (até 1h).
  await adminAuth.revokeRefreshTokens(targetUser.uid);
  await restampAccount(adminDb, adminAuth, targetUser.uid).catch(err => console.error('[team] marca', err));

  await saveTeamMember(targetUser.uid, {
    email: targetUser.email ?? email,
    displayName: targetUser.displayName ?? null,
    role,
    addedBy: admin.uid,
    addedByEmail: admin.email ?? null,
    addedAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({
    uid: targetUser.uid,
    email: targetUser.email,
    displayName: targetUser.displayName ?? null,
    role,
  });
}

/** Revoga o acesso de alguém ao painel (volta pra 'buyer'). */
export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const parsedBody = await validateBody(req, removeMemberSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const { uid } = parsedBody.data;

  if (uid === admin.uid) {
    return NextResponse.json({ error: 'Você não pode remover seu próprio acesso.' }, { status: 400 });
  }

  let targetUser;
  try {
    targetUser = await adminAuth.getUser(uid);
  } catch (err) {
    // A pessoa excluiu a própria conta: já não entra, só falta sair da lista.
    if ((err as { code?: string }).code === 'auth/user-not-found') {
      await removeTeamMember(uid);
      await forgetStaffDevices(uid).catch(e => console.error('[team] aparelhos', e));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 });
  }

  const existingClaims = (targetUser.customClaims ?? {}) as Record<string, unknown>;
  await adminAuth.setCustomUserClaims(uid, { ...existingClaims, role: 'buyer' });
  // As regras do banco recusam na hora token de login anterior a essa marca:
  // sem ela, o token antigo (com o papel) ainda valia por até 1h direto no
  // Firestore.
  await markStaffRevoked(uid, { at: FieldValue.serverTimestamp(), by: admin.uid });
  await adminAuth.revokeRefreshTokens(uid);
  await restampAccount(adminDb, adminAuth, uid).catch(err => console.error('[team] marca', err));
  await removeTeamMember(uid);
  // Os aparelhos que a pessoa usava no painel deixam de ter motivo para ficar guardados.
  await forgetStaffDevices(uid).catch(err => console.error('[team] aparelhos', err));

  return NextResponse.json({ ok: true });
}
