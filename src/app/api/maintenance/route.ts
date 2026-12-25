import { revalidatePath, revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { maintenanceDocId } from '@/lib/platform/maintenanceQueue';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireStaff, tooManyRequests, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { maintenanceActionSchema } from './schema';

// Validação simples de IPv4/IPv6, evita que um valor arbitrário em
// body.ip vire parte de um ID de documento no Firestore sem checagem
// (o .replace(/[.:]/g,'_') sozinho não neutraliza "/", por exemplo).
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;
function isValidIp(ip: string): boolean {
  if (typeof ip !== 'string' || ip.length === 0 || ip.length > 45) return false;
  if (IPV4_RE.test(ip)) return ip.split('.').every(n => Number(n) <= 255);
  return ip.includes(':') && IPV6_RE.test(ip);
}

// GET, retorna status atual + queue
export async function GET(req: NextRequest) {
  const user = await requireStaff(req);
  if (user instanceof NextResponse) return user;

  const snap = await adminDb.doc('maintenance/status').get();
  const status = snap.exists ? snap.data() : { active: false };

  const queueSnap = await adminDb.collection('maintenance_queue').orderBy('enteredAt', 'desc').limit(200).get();

  const queue = queueSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  return NextResponse.json({ status, queue });
}

// POST, toggle manutenção ou liberar IP
export async function POST(req: NextRequest) {
  const user = await requireStaff(req);
  if (user instanceof NextResponse) return user;

  if (!(await rateLimit(`maintenance:${user.uid}`, 30, 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(`maintenance:${user.uid}`));
  }

  const parsedBody = await validateBody(req, maintenanceActionSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;
  // Nome de quem mudou: o status da manutenção é público (e-mail não).
  const quem = await staffName(user);

  // toggle manutenção
  if (body.action === 'toggle') {
    let next = body.active;
    if (next === undefined) {
      const snap = await adminDb.doc('maintenance/status').get();
      next = !(snap.exists ? (snap.data()?.active ?? false) : false);
    }
    await adminDb.doc('maintenance/status').set(
      {
        active: next,
        updatedAt: new Date().toISOString(),
        updatedBy: quem,
      },
      { merge: true },
    );

    // CRÍTICO: purga o cache ISR de todas as páginas.
    // Sem isso, páginas já cacheadas pela CDN do Firebase Hosting
    // (homepage 15min, produtos 10min, sobre/termos/privacidade 24h)
    // continuam sendo servidas direto da CDN sem nunca invocar o
    // Cloud Run, e é lá que este middleware checa a manutenção.
    // Resultado sem isso: toggle fica "ativo" no Firestore mas o
    // visitante continua vendo o site normal até o cache expirar.
    revalidatePath('/', 'layout');
    revalidateTag('settings', { expire: 0 });

    return NextResponse.json({ active: next });
  }

  // liberar IP específico
  if (body.action === 'release' && body.ip) {
    if (!isValidIp(body.ip)) {
      return NextResponse.json({ error: 'IP inválido' }, { status: 400 });
    }
    // O ID tem que ser IDÊNTICO ao calculado em src/proxy.ts (HMAC do IP).
    const queueDocId = await maintenanceDocId(body.ip, process.env.STAFF_SESSION_SECRET);
    await adminDb.collection('maintenance_queue').doc(queueDocId).set(
      {
        ip: body.ip,
        released: true,
        releasedAt: new Date().toISOString(),
        releasedBy: quem,
      },
      { merge: true },
    );
    return NextResponse.json({ ok: true });
  }

  // liberar todos
  if (body.action === 'release_all') {
    const queueSnap = await adminDb.collection('maintenance_queue').get();
    // Lotes de até 400 (o limite do Firestore é 500 por batch).
    for (let i = 0; i < queueSnap.docs.length; i += 400) {
      const batch = adminDb.batch();
      queueSnap.docs.slice(i, i + 400).forEach(d =>
        batch.update(d.ref, {
          released: true,
          releasedAt: new Date().toISOString(),
          releasedBy: quem,
        }),
      );
      await batch.commit();
    }
    return NextResponse.json({ ok: true });
  }

  // limpar queue
  if (body.action === 'clear_queue') {
    const queueSnap = await adminDb.collection('maintenance_queue').get();
    for (let i = 0; i < queueSnap.docs.length; i += 400) {
      const batch = adminDb.batch();
      queueSnap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
}
