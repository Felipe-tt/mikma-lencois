import { connection } from 'next/server';
import sharp from 'sharp';
import { getAgentCatalog } from '@/lib/agentCatalog';

/**
 * Foto do produto para o Google Shopping, com no mínimo MIN pixels no lado
 * menor. As fotos antigas da loja têm 800x369 e o Merchant Center passa a
 * recusar menos de 500x500 em 2027. Foto já grande sai como está.
 */
const MIN = 600;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; n: string }> }) {
  await connection();
  const { id, n } = await ctx.params;
  const i = Number(n);
  if (!Number.isInteger(i) || i < 0 || i > 10) return new Response(null, { status: 404 });
  const product = (await getAgentCatalog()).find(p => p.id === id);
  const src = product?.images[i];
  // Só baixa o que está no cadastro do produto (nada vindo da URL).
  if (!src) return new Response(null, { status: 404 });
  const res = await fetch(src, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return new Response(null, { status: 502 });
  const input = Buffer.from(await res.arrayBuffer());
  const img = sharp(input);
  const { width = 0, height = 0 } = await img.metadata();
  const menor = Math.min(width, height);
  const scale = menor > 0 && menor < MIN ? MIN / menor : 1;
  const out = await img
    .resize(Math.round(width * scale), Math.round(height * scale), { kernel: 'lanczos3' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(out), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    },
  });
}
