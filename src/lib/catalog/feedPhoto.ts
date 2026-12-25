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

/** Buckets das fotos (os mesmos de images.remotePatterns no next.config). */
const BUCKETS = ['mikma-lencois.firebasestorage.app', 'mikma-lencois.appspot.com'];
/** Foto com caminho relativo vira https://mikma.com.br/... (lib/catalog/agentCatalog). */
const SITE_HOSTS = new Set(['mikma.com.br', 'www.mikma.com.br']);

/**
 * Só baixa foto do próprio site ou do bucket da loja. O painel grava as
 * URLs das fotos direto no Firestore, sem conferir o endereço; sem isso uma
 * URL qualquer no cadastro (servidor de metadados, rede interna) fazia o
 * servidor buscá-la a cada acesso à rota pública /feed/foto.
 */
export function isFeedPhotoUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (SITE_HOSTS.has(u.hostname)) return true;
    const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    const buckets = bucket ? [...BUCKETS, bucket] : BUCKETS;
    return u.hostname === 'firebasestorage.googleapis.com' && buckets.some(b => u.pathname.startsWith(`/v0/b/${b}/o/`));
  } catch {
    return false;
  }
}

const MAX_REDIRECTS = 3;

/** Baixa a foto; redirecionamento só é seguido para endereço também permitido. */
export async function fetchFeedPhoto(src: string, doFetch: typeof fetch = fetch): Promise<Response | null> {
  let url = src;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!isFeedPhotoUrl(url)) return null;
    const res = await doFetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'manual' });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!next) return res.ok ? res : null;
    url = new URL(next, url).href;
  }
  return null;
}

async function convert(src: string): Promise<Uint8Array | null> {
  const res = await fetchFeedPhoto(src);
  if (!res) return null;
  const img = sharp(Buffer.from(await res.arrayBuffer()));
  const { width = 0, height = 0 } = await img.metadata();
  const shortest = Math.min(width, height);
  const scale = shortest > 0 && shortest < MIN ? MIN / shortest : 1;
  const out = await img
    .resize(Math.round(width * scale), Math.round(height * scale), { kernel: 'lanczos3' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(out);
}

/** Converte uma vez por foto; pedidos juntos esperam a mesma conversão. Falha: null. */
export function feedPhoto(
  src: string,
  run: (src: string) => Promise<Uint8Array | null> = convert,
): Promise<Uint8Array | null> {
  const hit = converted.get(src);
  if (hit) return hit;
  const job = run(src).catch(err => {
    console.error('[feed/foto] falha ao converter', err);
    return null;
  });
  // Falha não fica guardada: a próxima tentativa busca de novo.
  void job.then(out => {
    if (!out && converted.get(src) === job) converted.delete(src);
  });
  if (converted.size >= MAX_CACHED) converted.delete(converted.keys().next().value!);
  converted.set(src, job);
  return job;
}
