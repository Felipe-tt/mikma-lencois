import 'server-only';

import type { NextRequest } from 'next/server';

import { maintenanceDocId } from '@/lib/platform/maintenanceQueue';
import { getMaintenanceQueueSnap, getMaintenanceStatusSnap } from '@/lib/platform/repository.server';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staff/staffSession';
import { staffSessionRevoked } from '@/lib/staff/staffSessionRevoked';

export const MAINTENANCE_PAY_ERROR =
  'A loja fechou por alguns minutos para manutenção. Nada foi cobrado e seus itens continuam na sacola: tente de novo daqui a pouco.';

/**
 * Site fechado para quem está pedindo? A mesma conta do proxy: equipe e IP
 * liberado passam. Quem já estava no checkout pagava com a loja fechada.
 */
export async function storeClosedFor(req: NextRequest, ip: string): Promise<boolean> {
  const status = await getMaintenanceStatusSnap();
  if (status.data()?.active !== true) return false;
  const cookie = req.cookies.get(STAFF_SESSION_COOKIE)?.value;
  const secret = process.env.STAFF_SESSION_SECRET;
  const session = cookie && secret ? await verifyStaffSession(cookie, secret) : null;
  if (session && !(await staffSessionRevoked(session))) return false;
  const queue = await getMaintenanceQueueSnap(await maintenanceDocId(ip, secret));
  return queue.data()?.released !== true;
}
