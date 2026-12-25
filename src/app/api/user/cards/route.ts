import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { listSavedCards } from '@/lib/payments/savedCards';

import { cardsCaller } from './guard';

/** Cartões salvos da conta, no ambiente de pagamento atual (sem o cardToken). */
export async function GET(req: NextRequest) {
  const caller = await cardsCaller(req, { name: 'cards-read', max: 60 });
  if (caller instanceof NextResponse) return caller;
  const cards = await listSavedCards(adminDb, caller.uid, caller.env);
  return NextResponse.json({ cards }, { headers: { 'Cache-Control': 'private, no-store' } });
}
