import 'server-only';

import { adminDb } from '@/lib/firebase/admin';

/**
 * Peso por unidade (kg) de cada produto, lido do cadastro numa única leitura
 * em lote. Produto apagado ou sem peso fica de fora (quem usa decide o padrão).
 */
export async function productWeights(ids: Array<string | undefined>): Promise<Map<string, number>> {
  const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 100);
  const out = new Map<string, number>();
  if (!unique.length) return out;
  try {
    const refs = unique.map(id => adminDb.collection('products').doc(id));
    const snaps = await adminDb.getAll(...refs, { fieldMask: ['weightKg'] });
    for (const s of snaps) {
      const w = Number(s.get('weightKg'));
      if (s.exists && Number.isFinite(w) && w > 0) out.set(s.id, w);
    }
  } catch (err) {
    console.warn('[productWeights] sem peso dos produtos (segue sem):', err);
  }
  return out;
}
