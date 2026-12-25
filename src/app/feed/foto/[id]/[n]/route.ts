import { connection } from 'next/server';

import { getAgentCatalog } from '@/lib/catalog/agentCatalog';
import { feedPhoto } from '@/lib/catalog/feedPhoto';

/** Foto do produto para o Google Shopping, aumentada até o mínimo (ver lib/catalog/feedPhoto). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; n: string }> }) {
  await connection();
  const { id, n } = await ctx.params;
  const i = Number(n);
  if (!Number.isInteger(i) || i < 0 || i > 10) return new Response(null, { status: 404 });
  const product = (await getAgentCatalog()).find(p => p.id === id);
  const src = product?.images[i];
  // Só baixa o que está no cadastro do produto (nada vindo da URL).
  if (!src) return new Response(null, { status: 404 });
  const out = await feedPhoto(src);
  if (!out) return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  return new Response(out.slice(), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    },
  });
}
