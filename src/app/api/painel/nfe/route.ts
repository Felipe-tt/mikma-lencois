import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { CertificateError, certificateInfo, removeCertificate, saveCertificate } from '@/lib/nfe/certificate';
import { nfeConfigFrom } from '@/lib/nfe/config';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireAdmin, validateBody, tooManyRequests } from '@/lib/platform/security';
import { getSettings } from '@/lib/settings/settings';

/**
 * Certificado digital A1 da nota fiscal (só admin).
 * GET: dados do certificado importado (titular, CNPJ, validade) ou null.
 * POST: importa o .pfx (base64) com a senha. DELETE: remove.
 * O arquivo e a senha nunca voltam para o navegador.
 */

export async function GET(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  return NextResponse.json({ certificate: await certificateInfo() });
}

// .pfx de A1 tem poucos KB; 100 KB em base64 cobre com folga.
const bodySchema = z.object({
  pfxBase64: z
    .string()
    .min(100)
    .max(140_000)
    .regex(/^[A-Za-z0-9+/=]+$/),
  password: z.string().min(1).max(200),
});

export async function POST(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  if (!(await rateLimit(`nfe-cert:${who.uid}`, 10, 60 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`nfe-cert:${who.uid}`), 'Muitas tentativas. Aguarde um pouco.');
  }
  // O teto padrão (8 KB) recusava o .pfx em base64 antes do schema.
  const parsed = await validateBody(req, bodySchema, 150_000);
  if (!parsed.ok) return parsed.response;
  try {
    const config = nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>);
    const info = await saveCertificate(Buffer.from(parsed.data.pfxBase64, 'base64'), parsed.data.password, config.cnpj);
    // Só a validade vai para as settings (públicas): o painel sabe que há certificado.
    await adminDb
      .collection('settings')
      .doc('store')
      .set({ nfeCertificado: { validTo: info.validTo } }, { merge: true });
    return NextResponse.json({ certificate: info });
  } catch (err) {
    if (err instanceof CertificateError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

export async function DELETE(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  await removeCertificate();
  await adminDb.collection('settings').doc('store').set({ nfeCertificado: FieldValue.delete() }, { merge: true });
  return NextResponse.json({ certificate: null });
}
