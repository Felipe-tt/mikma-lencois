import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { CatalogDraftPatchSchema, removedDraftImagePaths } from '@/lib/catalog/catalogDraft';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests, safeJson } from '@/lib/platform/security';

async function deleteDraftFiles(paths: string[]) {
  await Promise.all(
    paths.map(async path => {
      try {
        await adminStorage.bucket().file(path).delete({ ignoreNotFound: true });
      } catch {
        // não bloqueia a operação; a limpeza diária (cron retention) tenta de novo
      }
    }),
  );
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const key = `catalog-drafts:edit:${auth.decoded.uid}`;
  if (!(await rateLimit(key, 300, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const { id } = await params;

  if (!isDocId(id)) return invalidDocId();
  const ref = adminDb.collection('catalogDrafts').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Rascunho não encontrado' }, { status: 404 });
  if (snap.data()?.status === 'published') {
    return NextResponse.json({ error: 'Este rascunho já foi publicado' }, { status: 409 });
  }

  const body = await safeJson(req, 65536);
  if (!body.ok) return body.response;

  const parsed = CatalogDraftPatchSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  // Imagem tirada do rascunho: apaga o arquivo, senão fica órfão no Storage.
  const removed = parsed.data.images ? removedDraftImagePaths(snap.data()?.images, parsed.data.images) : [];
  await ref.update({ ...parsed.data, updatedAt: FieldValue.serverTimestamp() });
  await deleteDraftFiles(removed);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const { id } = await params;

  if (!isDocId(id)) return invalidDocId();
  const ref = adminDb.collection('catalogDrafts').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Rascunho não encontrado' }, { status: 404 });
  // As imagens de um rascunho publicado são as fotos do produto: apagar o
  // rascunho apagaria as fotos da loja.
  if (snap.data()?.status === 'published') {
    return NextResponse.json({ error: 'Este rascunho já foi publicado' }, { status: 409 });
  }

  // Apaga também as imagens já enviadas pro Storage, senão viram lixo órfão.
  await deleteDraftFiles(removedDraftImagePaths(snap.data()?.images, []));

  await ref.delete();
  return NextResponse.json({ ok: true });
}
