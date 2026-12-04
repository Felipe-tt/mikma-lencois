import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { runRetention } from '@/lib/retention';
import { storageFiles } from '@/lib/storageFiles';
import { cronUnauthorized } from '@/lib/cronAuth';

// Prazos de retenção da LGPD (ver lib/retention.ts). Uma vez por dia, pelo
// Worker de rotinas (workers/cron/schedule.mjs).
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  const result = await runRetention(adminDb, adminAuth, new Date(), storageFiles());
  return NextResponse.json({ ok: true, ...result });
}
