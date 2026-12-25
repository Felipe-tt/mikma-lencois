/**
 * src/lib/shipping/uberProof.ts
 * Comprovante da entrega Uber (foto da entrega e assinatura de quem recebeu).
 * A Uber só guarda as imagens por 30 dias (7 no painel dela); aqui elas são
 * copiadas para o nosso Storage, privadas para a equipe, e o caminho fica no
 * pedido. Serve de prova num "não recebi" ou numa contestação de pagamento
 * que chega meses depois.
 */

import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { privateFileMetadata } from '@/lib/platform/storageFiles';
import { uberGetDelivery, type UberDropoffVerification } from '@/lib/shipping/uberDirect';

type DocRef = FirebaseFirestore.DocumentReference;

const MAX_BYTES = 8 * 1024 * 1024;
/** Tentativas da rotina diária antes de desistir (a Uber apaga em 30 dias). */
const MAX_TRIES = 5;

/** Só baixa imagem servida pela própria Uber, por HTTPS (a URL vem de fora). */
export function isUberImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (u.hostname === 'uber.com' || u.hostname.endsWith('.uber.com'))
    );
  } catch {
    return false;
  }
}

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Tipo da imagem pelos primeiros bytes (o cabeçalho de quem serve não basta). */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function download(url: string): Promise<{ buf: Buffer; type: string } | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
  if (!res.ok) return null;
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) return null;
  const type = sniffImage(buf);
  return type ? { buf, type } : null;
}

interface ProofImages {
  picture?: string;
  signature?: string;
  signerName?: string;
}

/** Imagens que a Uber registrou na entrega (só URLs válidas da Uber). */
export function proofImages(v: UberDropoffVerification | null | undefined): ProofImages {
  const out: ProofImages = {};
  if (isUberImageUrl(v?.picture?.image_url)) out.picture = v.picture.image_url;
  const sig = v?.signature ?? v?.signature_proof;
  if (isUberImageUrl(sig?.image_url)) out.signature = sig.image_url;
  const name = typeof sig?.signer_name === 'string' ? sig.signer_name.trim().slice(0, 80) : '';
  if (name && out.signature) out.signerName = name;
  return out;
}

/**
 * Copia o comprovante da corrida entregue para o Storage e anota no pedido.
 * Consulta a corrida na Uber (o payload do webhook não é a fonte). Sem
 * imagem nenhuma registrada (entrega em mãos sem exigência), encerra sem
 * comprovante. Falha de rede deixa pendente para a rotina diária tentar de
 * novo. Nunca lança. Devolve true quando o pedido não precisa de outra
 * tentativa.
 */
export async function saveUberProof(orderRef: DocRef): Promise<boolean> {
  try {
    const order = (await orderRef.get()).data();
    const delivery = order?.delivery ?? {};
    const deliveryId = delivery.uberDirectDeliveryId as string | undefined;
    if (!deliveryId || !delivery.proofPending) return true;

    const d = await uberGetDelivery(deliveryId, !!delivery.uberSandbox);
    if (d.status !== 'delivered') return false;
    const imgs = proofImages(d.dropoff?.verification);

    const saved: Record<string, string> = {};
    for (const kind of ['picture', 'signature'] as const) {
      const url = imgs[kind];
      if (!url) continue;
      const img = await download(url);
      if (!img) throw new Error(`imagem ${kind} indisponível`);
      const path = `entregas-uber/${orderRef.id}/${deliveryId.replace(/[^\w-]/g, '_')}-${kind}.${IMAGE_TYPES[img.type]}`;
      await adminStorage
        .bucket()
        .file(path)
        .save(img.buf, {
          metadata: { contentType: img.type, cacheControl: 'private, max-age=0', metadata: privateFileMetadata() },
        });
      saved[kind] = path;
    }

    await adminDb.runTransaction(async tx => {
      const cur = (await tx.get(orderRef)).data();
      if (cur?.delivery?.uberDirectDeliveryId !== deliveryId) return;
      const update: Record<string, unknown> = {
        'delivery.proofPending': FieldValue.delete(),
        'delivery.proofTries': FieldValue.delete(),
      };
      if (saved.picture || saved.signature) {
        update['delivery.proof'] = {
          deliveryId,
          ...saved,
          ...(imgs.signerName ? { signerName: imgs.signerName } : {}),
          savedAt: new Date().toISOString(),
        };
      }
      tx.update(orderRef, update);
    });
    return true;
  } catch (err) {
    console.warn(`[uber] comprovante de ${orderRef.id} não salvo (tenta de novo depois):`, err);
    await orderRef.update({ 'delivery.proofTries': FieldValue.increment(1) }).catch(() => {});
    return false;
  }
}

/**
 * Rotina diária: tenta de novo os comprovantes que ficaram pendentes (webhook
 * cortado, Uber fora do ar). Desiste depois de algumas tentativas.
 */
export async function retryPendingUberProofs(db: FirebaseFirestore.Firestore = adminDb): Promise<number> {
  const snap = await db.collection('orders').where('delivery.proofPending', '==', true).limit(50).get();
  let done = 0;
  for (const doc of snap.docs) {
    const tries = Number(doc.data().delivery?.proofTries ?? 0);
    if (tries >= MAX_TRIES) {
      await doc.ref.update({ 'delivery.proofPending': FieldValue.delete() }).catch(() => {});
      continue;
    }
    if (await saveUberProof(doc.ref)) done++;
  }
  return done;
}
