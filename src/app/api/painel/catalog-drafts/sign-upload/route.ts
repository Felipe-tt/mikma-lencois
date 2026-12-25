import crypto from 'node:crypto';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { signerEmail } from '@/lib/firebase/signer';
import { readJson } from '@/lib/platform/body';
import { generateV4SignedUploadUrl } from '@/lib/platform/gcsSignedUrl';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests } from '@/lib/platform/security';

// Só webp, as imagens de rascunho já chegam convertidas pelo navegador
// (ver compressToWebp no client) antes de pedir a URL assinada.
const ALLOWED_TYPES = new Set(['image/webp']);
const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

const RequestSchema = z.object({
  files: z
    .array(
      z.object({
        contentType: z.string().refine(t => ALLOWED_TYPES.has(t), 'Só aceitamos webp aqui'),
        sizeBytes: z.number().int().positive().max(MAX_SIZE_BYTES, 'Arquivo muito grande (máx 5MB)'),
      }),
    )
    .min(1)
    .max(20),
});

/**
 * Cabeçalhos assinados junto com a URL. O x-goog-content-length-range faz o
 * próprio Storage recusar um corpo maior que o tamanho declarado (que já
 * passou pelo teto de 5MB acima); sem ele, a URL aceitava qualquer tamanho.
 */
function draftUploadHeaders(token: string, sizeBytes: number): Record<string, string> {
  return {
    'x-goog-content-length-range': `1,${Math.min(sizeBytes, MAX_SIZE_BYTES)}`,
    'x-goog-meta-firebasestoragedownloadtokens': token,
    'x-goog-meta-cache-control': 'public, max-age=31536000, immutable',
  };
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const key = `catalog-drafts:sign-upload:${auth.decoded.uid}`;
  if (!(await rateLimit(key, 60, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '';
  const clientEmail = await signerEmail();
  const now = new Date();
  const folder = `products/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;

  const results = await Promise.all(
    parsed.data.files.map(async file => {
      const token = crypto.randomUUID();
      const destination = `${folder}/draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.webp`;
      const headers = draftUploadHeaders(token, file.sizeBytes);

      const signedUrl = await generateV4SignedUploadUrl({
        bucket,
        objectPath: destination,
        clientEmail,
        contentType: 'image/webp',
        expiresInSeconds: 15 * 60,
        extensionHeaders: headers,
      });

      const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(destination)}?alt=media&token=${token}`;

      // O navegador manda exatamente estes cabeçalhos no PUT (fazem parte
      // da assinatura): Content-Type mais os de headers.
      return { signedUrl, publicUrl, destination, headers };
    }),
  );

  return NextResponse.json({ uploads: results });
}
