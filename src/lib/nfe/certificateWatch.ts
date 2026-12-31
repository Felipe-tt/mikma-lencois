import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { TIME_ZONE } from '@/lib/utils/format';

import type { CertInfo } from './certificate';
import { loadCertificateState, saveCertificateState } from './repository.server';

const DAY = 24 * 60 * 60 * 1000;
/** Pedido que esperou mais que isto pelo certificado novo: a nota é decisão da equipe. */
const MAX_GAP_MS = 30 * DAY;

/** Um aviso por etapa: 30 dias, 7 dias, véspera e, vencido, um por semana. */
function certificateStage(validTo: number, now: number): string | null {
  const left = validTo - now;
  if (left <= 0) return `vencido-${Math.floor(-left / (7 * DAY))}`;
  if (left <= DAY) return '1';
  if (left <= 7 * DAY) return '7';
  return left <= 30 * DAY ? '30' : null;
}

/**
 * O A1 vale um ano. Vencido, a emissão automática parava sem ninguém saber, e
 * o pedido pago havia mais de 3 dias saía da busca: mesmo com o certificado
 * novo, a nota dele não saía. Avisa antes, e guarda desde quando ficou sem,
 * para a rotina voltar até lá.
 */
export async function watchCertificate(
  info: CertInfo,
  autoEmit: boolean,
  now = Date.now(),
): Promise<{ expired: boolean; gapSince: number | null }> {
  const validTo = Date.parse(info.validTo);
  if (!Number.isFinite(validTo)) return { expired: false, gapSince: null };
  const state = await loadCertificateState();
  const expired = validTo <= now;
  const stage = certificateStage(validTo, now);
  const key = stage && `${info.validTo}:${stage}`;
  if (key && state.avisoCertificado !== key) {
    await saveCertificateState({ avisoCertificado: key, ...(expired ? { certificadoVenceuEm: validTo } : {}) });
    const day = new Date(validTo).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE });
    const waiting = autoEmit
      ? ' As notas dos pedidos pagos esperam até 30 dias e saem quando o novo for importado.'
      : '';
    const message = expired
      ? `O certificado digital venceu em ${day} e as notas pararam de sair.${waiting}`
      : `O certificado digital vence em ${day}. Renove e importe o novo em Configurações, Nota fiscal, para as notas não pararem.`;
    const url = '/painel/configuracoes';
    await notifyInApp({ type: 'nfe_certificate', message, url, dedupeKey: 'certificado-nfe' });
    await notifySeller({
      title: expired ? 'Certificado da nota fiscal venceu' : 'Certificado da nota fiscal vai vencer',
      body: message,
      url,
      data: { event: 'nfe_certificate' },
    });
  }
  const gap = state.certificadoVenceuEm;
  return { expired, gapSince: typeof gap === 'number' && now - gap < MAX_GAP_MS ? gap : null };
}
