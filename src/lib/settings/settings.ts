import 'server-only';

import { cacheLife, cacheTag } from 'next/cache';

import { adminDb } from '@/lib/firebase/admin';
import { pauseNotice, returnPassed, type PauseSettings } from '@/lib/settings/salesPause';
import { STORE_DEFAULTS, withStoreDefaults, type StoreSettings } from '@/lib/settings/storeSettings';
import { freeShippingSuspended, getShippingLedgerBalanceCents } from '@/lib/shipping/shippingLedger';
import { dayBr } from '@/lib/utils/format';
import { serialize } from '@/lib/utils/serialize';

let cached: StoreSettings | null = null;
let cachedAt = 0;
// TTL curto: mudanças no painel (ex: raio de entrega Uber) precisam refletir
// quase imediatamente. 1h de cache fazia o admin mudar uma config e o site
// continuar servindo o valor antigo por até 1 hora. Trade-off: mais uma
// leitura no Firestore por minuto (irrelevante em custo) em troca de
// configurações que funcionam quando salvas.
const TTL = 60_000; // 1 minuto

export async function getSettings(): Promise<StoreSettings> {
  if (cached && Date.now() - cachedAt < TTL) return cached;
  try {
    const snap = await adminDb.collection('settings').doc('store').get();
    cached = withStoreDefaults(snap.exists ? snap.data() : undefined);
    cachedAt = Date.now();
    return cached;
  } catch {
    return STORE_DEFAULTS;
  }
}

/** Esquece o cache de 1 min desta instância (o painel acabou de salvar). */
export function clearSettingsCache(): void {
  cached = null;
  cachedAt = 0;
}

/**
 * Configurações e aviso de pausa lidos agora, numa leitura só, para o que
 * cobra (pagamento, cotação do checkout). O cache de 1 min é por instância
 * do Cloud Run e o painel só limpa a que recebeu o pedido: na outra, o
 * pagamento podia sair com o desconto PIX, o frete ou o modo de teste de
 * até 1 min atrás. Também renova o cache desta instância.
 */
export async function getSettingsNow(): Promise<{ settings: StoreSettings; pausedNotice: string | null }> {
  try {
    const snap = await adminDb.collection('settings').doc('store').get();
    const data = snap.exists ? snap.data() : undefined;
    cached = withStoreDefaults(data);
    cachedAt = Date.now();
    return { settings: cached, pausedNotice: pauseNotice((data ?? {}) as PauseSettings, dayBr(new Date())) };
  } catch {
    // Mesmo pior caso do getSettings: valores padrão, sem bloquear a venda.
    return { settings: STORE_DEFAULTS, pausedNotice: null };
  }
}

/**
 * O que o site anuncia segue o que a cotação cobra: com o frete grátis
 * suspenso pelo teto do caixa de frete, o valor mínimo vira 0 (some a barra
 * "faltam R$ X") e a faixa de aviso que fala de grátis sai do ar. Antes o
 * site continuava prometendo frete grátis e a cotação cobrava.
 */
export function withPublicOffer(s: StoreSettings, ledgerBalanceCents: number | undefined): StoreSettings {
  // Sem frete grátis configurado não há oferta para tirar do ar.
  if (s.freeShippingThresholdCents <= 0 || !freeShippingSuspended(s, ledgerBalanceCents)) return s;
  return {
    ...s,
    freeShippingThresholdCents: 0,
    topbarText: /gr[aá]tis/i.test(s.topbarText ?? '') ? '' : s.topbarText,
  };
}

/**
 * Configurações para as páginas da loja: em cache ('use cache') por 1 min,
 * como o getSettings, e limpas na hora com revalidateTag('settings') quando
 * o painel salva. Entram no HTML estático (prerender parcial).
 */
export async function getStoreSettings(): Promise<StoreSettings> {
  'use cache';
  cacheTag('settings');
  // Lê direto (sem o cache em memória do getSettings): depois de um
  // revalidateTag('settings') a página já sai com o valor novo.
  try {
    const [snap, ledgerBalanceCents] = await Promise.all([
      adminDb.collection('settings').doc('store').get(),
      getShippingLedgerBalanceCents(),
    ]);
    cacheLife({ stale: 60, revalidate: 60, expire: 86_400 });
    const s = withStoreDefaults(snap.exists ? snap.data() : undefined);
    // Volta marcada que já passou: o aviso do topo não promete mais essa data.
    if (returnPassed(s.salesPausedUntil, dayBr(new Date()))) s.salesPausedUntil = '';
    return serialize<StoreSettings>(withPublicOffer(s, ledgerBalanceCents));
  } catch {
    cacheLife({ stale: 30, revalidate: 60, expire: 300 });
    return STORE_DEFAULTS;
  }
}

/**
 * Aviso de vendas pausadas lido direto do banco (sem o cache de 1 min):
 * ligar a pausa no painel bloqueia a próxima compra na hora.
 */
export async function getPauseNoticeNow(): Promise<string | null> {
  try {
    const snap = await adminDb.collection('settings').doc('store').get();
    return pauseNotice((snap.data() ?? {}) as PauseSettings, dayBr(new Date()));
  } catch {
    return null;
  }
}
