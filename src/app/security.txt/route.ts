import { connection } from 'next/server';

import { SITE_URL } from '@/lib/catalog/agentCatalog';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { getStoreSettings } from '@/lib/settings/settings';

/**
 * security.txt (RFC 9116): onde reportar uma falha de segurança. Servido em
 * /.well-known/security.txt (rewrite no next.config). O contato vem das
 * configurações da loja e a validade se renova sozinha (o RFC exige Expires).
 */
export async function GET() {
  await connection();
  const s = await getStoreSettings();
  const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
  const contacts = [
    s.storeEmail ? `Contact: mailto:${s.storeEmail}` : null,
    storeWhatsapp({ storePhone: s.storePhone }) ? `Contact: ${storeWhatsapp({ storePhone: s.storePhone })}` : null,
    `Contact: ${SITE_URL}/sobre`,
  ].filter(Boolean);
  const body = [
    ...contacts,
    `Expires: ${expires}`,
    'Preferred-Languages: pt, en',
    `Canonical: ${SITE_URL}/.well-known/security.txt`,
    '',
  ].join('\n');
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}
