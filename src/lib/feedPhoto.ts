import sharp from 'sharp';

/**
 * Foto do produto para o Google Shopping, com no mínimo MIN pixels no lado
 * menor. As fotos antigas da loja têm 800x369 e o Merchant Center passa a
 * recusar menos de 500x500 em 2027. Foto já grande sai como está.
 */
const MIN = 600;

/**
 * Fotos já convertidas, por instância. A rota /feed/foto é pública e ignora
 * a query (?v=), então cada ?v= diferente passava reto pela CDN e baixava e
 * reprocessava a foto de novo no servidor. A chave é a URL da foto do
 * cadastro: trocou a foto, converte de novo.
 */
const MAX_CACHED = 40;
const converted = new Map<string, Promise<Uint8Array | null>>();

async function convert(src: string): Promise<Uint8Array | null> {
  const res = await fetch(src, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const img = sharp(Buffer.from(await res.arrayBuffer()));
  const { width = 0, height = 0 } = await img.metadata();
  const menor = Math.min(width, height);
  const scale = menor > 0 && menor < MIN ? MIN / menor : 1;
  const out = await img
    .resize(Math.round(width * scale), Math.round(height * scale), { kernel: 'lanczos3' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(out);
}

/** Converte uma vez por foto; pedidos juntos esperam a mesma conversão. Falha: null. */
export function feedPhoto(src: string, run: (src: string) => Promise<Uint8Array | null> = convert): Promise<Uint8Array | null> {
  const hit = converted.get(src);
  if (hit) return hit;
  const job = run(src).catch(err => {
    console.error('[feed/foto] falha ao converter', err);
    return null;
  });
  // Falha não fica guardada: a próxima tentativa busca de novo.
  void job.then(out => { if (!out && converted.get(src) === job) converted.delete(src); });
  if (converted.size >= MAX_CACHED) converted.delete(converted.keys().next().value!);
  converted.set(src, job);
  return job;
}
