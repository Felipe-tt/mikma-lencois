import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { deleteSavedCard, isCardId, updateSavedCard } from '@/lib/payments/savedCards';
import { readJson } from '@/lib/platform/body';

import { cardsCaller } from '../guard';

const notFound = () => NextResponse.json({ error: 'Cartão não encontrado.' }, { status: 404 });

const patchSchema = z
  .object({
    label: z.string().max(60).optional(),
    isDefault: z.literal(true).optional(),
  })
  .strict()
  .refine(v => v.label !== undefined || v.isDefault !== undefined);

/** Apelido do cartão e cartão padrão. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await cardsCaller(req, { name: 'cards-write', max: 30 });
  if (caller instanceof NextResponse) return caller;
  const { id } = await params;
  if (!isCardId(id)) return notFound();
  const parsed = patchSchema.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  return (await updateSavedCard(adminDb, caller.uid, id, parsed.data)) ? NextResponse.json({ ok: true }) : notFound();
}

/** Tira o cartão da conta. O cardToken é apagado junto. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await cardsCaller(req, { name: 'cards-write', max: 30 });
  if (caller instanceof NextResponse) return caller;
  const { id } = await params;
  if (!isCardId(id)) return notFound();
  return (await deleteSavedCard(adminDb, caller.uid, id)) ? NextResponse.json({ ok: true }) : notFound();
}
