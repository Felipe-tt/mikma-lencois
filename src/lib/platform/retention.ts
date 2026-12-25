import 'server-only';

import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';

import { DRAFT_IMAGE_PATH_RE } from '@/lib/catalog/catalogDraft';
import { deleteConversation } from '@/lib/email/deleteConversation';
import { piiPatch } from '@/lib/platform/piiCrypto';
import type { StoredFiles } from '@/lib/platform/storageFiles';
import { returnCostsRef } from '@/lib/returns/returnCosts';

/**
 * Prazos de retenção (LGPD), os mesmos da Política de Privacidade:
 * - pedido: 5 anos (prazo fiscal e do consumidor); depois disso o pedido
 *   fica só com os números (itens, valores, cidade) e perde nome, e-mail,
 *   endereço, IP e a avaliação do detector de golpe;
 * - nota fiscal (XML com nome, CPF e endereço): 5 anos contados do 1º de
 *   janeiro seguinte ao da emissão (CTN, art. 173);
 * - atendimento e trocas: 5 anos (conversa sem mensagem nova; troca pedida),
 *   com os anexos e as fotos;
 * - IP de quem fez o pedido: 1 ano (serve para o detector de golpe, que só
 *   compara pedidos recentes);
 * - conta de convidado sem pedido: 90 dias sem uso;
 * - pedido de "Avise-me quando chegar": 1 ano;
 * - fila da manutenção: 30 dias;
 * - login confiável: 180 dias;
 * - notificações do sino da equipe: 90 dias;
 * - links por e-mail (confirmar login, senha nova, cadastro): 1 dia depois
 *   de vencer.
 * A mesma rotina criptografa o CPF e o telefone que ainda estejam em claro
 * em perfis antigos.
 */
export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION = {
  orderYears: 5,
  orderIpDays: 365,
  guestDays: 90,
  restockDays: 365,
  maintenanceQueueDays: 30,
  supportYears: 5,
  /** Registro de quem da equipe abriu CPF e telefone de cliente. */
  piiAccessLogDays: 365,
  /** Foto de troca enviada que não entrou em nenhuma troca. */
  orphanReturnPhotoHours: 48,
  /** Imagem de rascunho do catálogo que nenhum rascunho nem produto usa. */
  orphanDraftImageHours: 48,
  /** Login marcado como confiável (lib/auth/loginTicket.ts): depois disso, CPF pede para entrar de novo. */
  trustedLoginDays: 180,
  /**
   * Links por e-mail (confirmar login, senha nova, cadastro), com e-mail e
   * IP: 1 dia depois de vencer. O "Não fui eu" do login vale 1 dia.
   */
  emailLinkDays: 1,
  /**
   * Aparelhos em que o cliente entrou (lib/auth/userDevices.ts): cada um sai da
   * lista 13 meses depois do último login por ele (o cookie dura 1 ano), e a
   * lista toda sai quando a conta passa esse tempo sem login.
   */
  knownDeviceDays: 400,
  /** Notificações do sino da equipe (notifications/seller/items). */
  sellerNotificationDays: 90,
} as const;

/** Data limite: o que foi criado antes dela passou do prazo. */
export function cutoffIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}

function yearsAgoIso(now: Date, years: number): string {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString();
}

export function orderCutoffIso(now: Date): string {
  return yearsAgoIso(now, RETENTION.orderYears);
}

/**
 * Nota emitida antes desta data já passou do prazo fiscal: 5 anos contados
 * do 1º de janeiro seguinte ao da emissão. Em 2032 saem as de 2026.
 */
export function nfeCutoffIso(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear() - 5, 0, 1)).toISOString();
}

/** Sem Storage (testes que não mexem em arquivo). */
const noFiles: StoredFiles = {
  deletePrefix: async () => {},
  deletePath: async () => {},
  privatizePrefix: async () => 0,
  listOlderThan: async () => [],
};

/** Campos que um pedido antigo perde. A cidade e o estado ficam para relatórios. */
function anonymizedOrderPatch(address: { city?: string; state?: string } | undefined, nowIso: string) {
  return {
    customerName: FieldValue.delete(),
    customerEmail: FieldValue.delete(),
    clientIp: FieldValue.delete(),
    addressKey: FieldValue.delete(),
    // Foto e assinatura da entrega Uber (lib/shipping/uberProof.ts): os arquivos saem junto.
    'delivery.proof': FieldValue.delete(),
    address: {
      cep: '',
      street: '',
      number: '',
      neighborhood: '',
      city: address?.city ?? '',
      state: address?.state ?? '',
    },
    anonymizedAt: nowIso,
  };
}

interface RetentionResult {
  piiEncrypted: number;
  ordersAnonymized: number;
  orderIpsRemoved: number;
  guestsDeleted: number;
  restockDeleted: number;
  /** Avaliações do detector de golpe que saíram do pedido para orderRisk. */
  riskMoved: number;
  queueDeleted: number;
  nfeDeleted: number;
  conversationsDeleted: number;
  piiLogDeleted: number;
  /** Fotos de troca enviadas e nunca usadas numa troca. */
  orphanPhotosDeleted: number;
  /** Imagens de rascunho do catálogo (draft_*.webp) que ficaram sem dono. */
  orphanDraftImagesDeleted: number;
  /** Anexos antigos de e-mail que deixaram de ser públicos. */
  attachmentsPrivatized: number;
  returnsDeleted: number;
  /** Tickets de login vencidos e logins confiáveis antigos. */
  loginTicketsDeleted: number;
  /** Links por e-mail vencidos (confirmar login, senha nova, cadastro). */
  emailLinksDeleted: number;
  /** Listas de aparelhos de contas sem login há 13 meses. */
  deviceListsDeleted: number;
  /** Notificações do sino da equipe com mais de 90 dias. */
  sellerNotificationsDeleted: number;
}

/** Nome do arquivo de imagem de rascunho, também dentro de uma URL codificada. */
const DRAFT_FILE_NAME_RE = /draft_\d+_[a-z0-9]+\.webp/g;

// Por rodada: a rotina roda todo dia, então o que sobrar sai no dia seguinte
// (e cada rodada cabe no tempo de uma requisição).
const BATCH = 300;

export async function runRetention(
  db: Firestore,
  auth: Auth,
  now = new Date(),
  files: StoredFiles = noFiles,
): Promise<RetentionResult> {
  const nowIso = now.toISOString();
  const r: RetentionResult = {
    piiEncrypted: 0,
    ordersAnonymized: 0,
    orderIpsRemoved: 0,
    guestsDeleted: 0,
    restockDeleted: 0,
    queueDeleted: 0,
    riskMoved: 0,
    nfeDeleted: 0,
    conversationsDeleted: 0,
    returnsDeleted: 0,
    piiLogDeleted: 0,
    attachmentsPrivatized: 0,
    orphanPhotosDeleted: 0,
    orphanDraftImagesDeleted: 0,
    loginTicketsDeleted: 0,
    emailLinksDeleted: 0,
    deviceListsDeleted: 0,
    sellerNotificationsDeleted: 0,
  };

  // Perfis antigos com CPF/telefone em claro: criptografa (ver lib/platform/piiCrypto.ts).
  if (process.env.PII_ENCRYPTION_KEY) {
    for (const field of ['cpf', 'phone'] as const) {
      const legacy = await db.collection('users').orderBy(field).limit(BATCH).get();
      for (const doc of legacy.docs) {
        const value = doc.get(field);
        if (typeof value !== 'string') continue;
        await doc.ref.set(piiPatch({ [field]: value }), { merge: true });
        r.piiEncrypted++;
      }
    }
  }

  // Pedidos: um cursor (ops/retention) guarda até onde cada limpeza já foi,
  // para cada pedido ser lido uma vez só, e não todo dia.
  const cursorRef = db.collection('ops').doc('retention');
  const cursor = (await cursorRef.get()).data() ?? {};

  // Pedidos com mais de 5 anos: anonimiza.
  const anonCut = orderCutoffIso(now);
  const old = await db
    .collection('orders')
    .where('createdAt', '>=', String(cursor.anonymizedUpTo ?? ''))
    .where('createdAt', '<', anonCut)
    .orderBy('createdAt')
    .limit(BATCH)
    .get();
  for (const doc of old.docs) {
    if (!doc.get('anonymizedAt')) {
      await files.deletePrefix(`entregas-uber/${doc.id}/`);
      await doc.ref.update(anonymizedOrderPatch(doc.get('address'), nowIso));
      // A avaliação do detector de golpe (outras contas, IPs) sai junto.
      await db.collection('orderRisk').doc(doc.id).delete();
      r.ordersAnonymized++;
    }
  }
  const anonymizedUpTo = old.size < BATCH ? anonCut : String(old.docs[old.size - 1].get('createdAt'));

  // IP dos pedidos com mais de 1 ano.
  const ipCut = cutoffIso(now, RETENTION.orderIpDays);
  const withIp = await db
    .collection('orders')
    .where('createdAt', '>=', String(cursor.ipRemovedUpTo ?? ''))
    .where('createdAt', '<', ipCut)
    .orderBy('createdAt')
    .limit(BATCH)
    .get();
  for (const doc of withIp.docs) {
    if (!doc.get('clientIp')) continue;
    await doc.ref.update({ clientIp: FieldValue.delete() });
    r.orderIpsRemoved++;
  }
  const ipRemovedUpTo = withIp.size < BATCH ? ipCut : String(withIp.docs[withIp.size - 1].get('createdAt'));
  await cursorRef.set({ anonymizedUpTo, ipRemovedUpTo, lastRunAt: nowIso }, { merge: true });

  // Pedidos antigos com a avaliação inteira do detector de golpe no próprio
  // pedido (que o cliente lê): a avaliação vai para orderRisk (só a equipe
  // lê) e o pedido fica só com o hold. Ver lib/orders/risk.ts.
  const legacyRisk = await db
    .collection('orders')
    .where('risk.level', 'in', ['baixo', 'atencao', 'alto'])
    .limit(BATCH)
    .get();
  for (const doc of legacyRisk.docs) {
    const risk = doc.get('risk') as { hold?: boolean } & Record<string, unknown>;
    await db.collection('orderRisk').doc(doc.id).set(risk, { merge: true });
    await doc.ref.update({ risk: { hold: !!risk.hold } });
    r.riskMoved++;
  }

  // Status da manutenção (público) gravado com o e-mail de quem mudou: fica
  // só "Equipe". Hoje grava o nome (lib/staff/staffName.ts).
  const statusRef = db.collection('maintenance').doc('status');
  if (String((await statusRef.get()).data()?.updatedBy ?? '').includes('@')) {
    await statusRef.update({ updatedBy: 'Equipe' });
  }

  // Contas de convidado (login anônimo) paradas há 90 dias e sem pedido.
  const guestCutoff = now.getTime() - RETENTION.guestDays * DAY_MS;
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) {
      if (r.guestsDeleted >= BATCH) break;
      if (u.providerData.length > 0 || u.email) continue;
      const last = Date.parse(u.metadata.lastRefreshTime ?? u.metadata.lastSignInTime ?? u.metadata.creationTime);
      if (!(last < guestCutoff)) continue;
      const orders = await db.collection('orders').where('userId', '==', u.uid).limit(1).get();
      if (!orders.empty) continue;
      await Promise.all([
        auth.deleteUser(u.uid),
        db.collection('users').doc(u.uid).delete(),
        db.collection('carts').doc(u.uid).delete(),
      ]);
      r.guestsDeleted++;
    }
    pageToken = r.guestsDeleted >= BATCH ? undefined : page.pageToken;
  } while (pageToken);

  // "Avise-me quando chegar" com mais de 1 ano.
  const restock = await db
    .collection('restockRequests')
    .where('createdAt', '<', cutoffIso(now, RETENTION.restockDays))
    .limit(BATCH)
    .get();
  await Promise.all(restock.docs.map(d => d.ref.delete()));
  r.restockDeleted = restock.size;

  // Notas fiscais fora do prazo fiscal. Grupo de coleção (orders/*/nfeDocs):
  // sem o índice pronto a consulta falha, e o resto da rotina segue.
  try {
    const xmls = await db.collectionGroup('nfeDocs').where('createdAt', '<', nfeCutoffIso(now)).limit(BATCH).get();
    await Promise.all(xmls.docs.map(d => d.ref.delete()));
    r.nfeDeleted = xmls.size;
  } catch (err) {
    console.error('[retention] notas fiscais antigas', err);
  }

  // Atendimento e trocas com mais de 5 anos, com os anexos e as fotos.
  const supportCut = yearsAgoIso(now, RETENTION.supportYears);
  const convs = await db.collection('conversations').where('lastMessageAt', '<', supportCut).limit(50).get();
  for (const c of convs.docs) {
    await deleteConversation(db, files, c.ref);
    r.conversationsDeleted++;
  }
  // Fotos de troca enviadas que não entraram em troca nenhuma (a pessoa
  // desistiu no meio, ou alguém enchendo o Storage, que aceita foto de
  // qualquer sessão): saem em 2 dias.
  try {
    const old = await files.listOlderThan('returns/', now.getTime() - RETENTION.orphanReturnPhotoHours * 3_600_000);
    if (old.length) {
      const used = new Set<string>();
      for (const t of (await db.collection('returns').select('fotos').get()).docs) {
        for (const f of (t.get('fotos') as unknown[] | undefined) ?? []) if (typeof f === 'string') used.add(f);
      }
      const orphans = old.filter(p => !used.has(p)).slice(0, BATCH);
      await Promise.all(orphans.map(p => files.deletePath(p)));
      r.orphanPhotosDeleted = orphans.length;
    }
  } catch (err) {
    console.error('[retention] fotos de troca sem troca', err);
  }

  // Imagens de rascunho do catálogo sem dono: upload que não chegou a entrar
  // no rascunho (aba fechada, PATCH que falhou) ou que saiu dele sem o
  // arquivo ser apagado. Fica tudo o que algum rascunho (inclusive os já
  // publicados) ou produto ainda cita, pelo nome do arquivo, que é único.
  try {
    const old = (
      await files.listOlderThan(
        'products/',
        now.getTime() - RETENTION.orphanDraftImageHours * 3_600_000,
        'products/**/draft_*.webp',
      )
    ).filter(p => DRAFT_IMAGE_PATH_RE.test(p));
    if (old.length) {
      const used = new Set<string>();
      for (const col of ['catalogDrafts', 'products']) {
        for (const d of (await db.collection(col).get()).docs) {
          for (const name of JSON.stringify(d.data()).match(DRAFT_FILE_NAME_RE) ?? []) used.add(name);
        }
      }
      const orphans = old.filter(p => !used.has(p.slice(p.lastIndexOf('/') + 1))).slice(0, BATCH);
      await Promise.all(orphans.map(p => files.deletePath(p)));
      r.orphanDraftImagesDeleted = orphans.length;
    }
  } catch (err) {
    console.error('[retention] imagens de rascunho sem dono', err);
  }

  // Anexos de e-mail de antes de ficarem privados: fecha o acesso público.
  try {
    r.attachmentsPrivatized = await files.privatizePrefix('email-attachments/');
  } catch (err) {
    console.error('[retention] anexos de e-mail', err);
  }
  const returns = await db.collection('returns').where('createdAt', '<', supportCut).limit(BATCH).get();
  for (const t of returns.docs) {
    const photos = (t.get('fotos') as unknown[] | undefined) ?? [];
    await Promise.all(photos.filter((f): f is string => typeof f === 'string').map(f => files.deletePath(f)));
    await t.ref.delete();
    // Custo da coleta pela Uber (lib/returns/returnCosts.ts) sai junto.
    await returnCostsRef(t.ref).delete();
    r.returnsDeleted++;
  }

  // Fila da manutenção com mais de 30 dias.
  const queue = await db
    .collection('maintenance_queue')
    .where('lastSeenAt', '<', cutoffIso(now, RETENTION.maintenanceQueueDays))
    .limit(BATCH)
    .get();
  await Promise.all(queue.docs.map(d => d.ref.delete()));
  r.queueDeleted = queue.size;

  // Registro de acesso a CPF e telefone com mais de 1 ano.
  const piiLog = await db
    .collection('piiAccessLog')
    .where('at', '<', cutoffIso(now, RETENTION.piiAccessLogDays))
    .limit(BATCH)
    .get();
  await Promise.all(piiLog.docs.map(d => d.ref.delete()));
  r.piiLogDeleted = piiLog.size;

  // Ticket de login que ninguém usou e login confiável antigo (ver lib/auth/loginTicket.ts).
  const [tickets, trusted] = await Promise.all([
    db.collection('login_tickets').where('expiresAt', '<', now.toISOString()).limit(BATCH).get(),
    db.collection('trusted_logins').where('at', '<', cutoffIso(now, RETENTION.trustedLoginDays)).limit(BATCH).get(),
  ]);
  await Promise.all([...tickets.docs, ...trusted.docs].map(d => d.ref.delete()));
  r.loginTicketsDeleted = tickets.size + trusted.size;

  // Links por e-mail vencidos: ficavam para sempre, com e-mail e IP.
  const linkCut = now.getTime() - RETENTION.emailLinkDays * DAY_MS;
  const links = await Promise.all(
    ['login_challenges', 'password_resets', 'email_verifications'].map(col =>
      db.collection(col).where('expiresAt', '<', linkCut).limit(BATCH).get(),
    ),
  );
  await Promise.all(links.flatMap(s => s.docs.map(d => d.ref.delete())));
  r.emailLinksDeleted = links.reduce((n, s) => n + s.size, 0);

  // Aparelhos de conta sem login há 13 meses (o login atualiza updatedAt).
  const devices = await db
    .collection('userDevices')
    .where('updatedAt', '<', cutoffIso(now, RETENTION.knownDeviceDays))
    .limit(BATCH)
    .get();
  await Promise.all(devices.docs.map(d => d.ref.delete()));
  r.deviceListsDeleted = devices.size;

  // Sino da equipe: cada pedido, entrega e alerta vira uma linha que ficava
  // para sempre. O createdAt é Timestamp do servidor (serverTimestamp).
  const bell = await db
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .where('createdAt', '<', new Date(now.getTime() - RETENTION.sellerNotificationDays * DAY_MS))
    .limit(BATCH)
    .get();
  await Promise.all(bell.docs.map(d => d.ref.delete()));
  r.sellerNotificationsDeleted = bell.size;

  return r;
}
