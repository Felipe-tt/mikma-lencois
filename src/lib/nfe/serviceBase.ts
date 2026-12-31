import { createHmac, timingSafeEqual } from 'crypto';

import * as Sentry from '@sentry/nextjs';
import { FieldValue } from 'firebase-admin/firestore';

import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { withPii } from '@/lib/platform/piiCrypto';
import { getSettings } from '@/lib/settings/settings';
import { foldText } from '@/lib/shared/text';
import { TIME_ZONE } from '@/lib/utils/format';

import { loadCertificate } from './certificate';
import { nfeConfigFrom, type NfeConfig, type NfeEnvironment } from './config';
import { municipalityFromCep, type CepMunicipality } from './ibge';
import type { SefazCert } from './sefaz';
import type { NfeRecord } from './types';

// Base da NF-e do pedido: erros, referências no banco, contexto (certificado
// e configuração) e o município do destinatário.

export class NfeError extends Error {
  constructor(
    message: string,
    public readonly httpStatus = 400,
  ) {
    super(message);
  }
}

export const nfeField = (env: NfeEnvironment) => (env === 'producao' ? 'nfe' : 'nfeTeste');

export const PAID_STATUSES = new Set(['paid', 'preparing', 'shipped', 'delivered']);
// A SEFAZ só deixa cancelar a NF-e até 24h depois da autorização.
export const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;
// Sem resposta da SEFAZ por este tempo e a nota não consta lá: reenvia.
export const RESEND_AFTER_MS = 2 * 60 * 1000;
export const NO_CERT = 'Importe o certificado digital A1 em Configurações > Nota fiscal para emitir notas.';

export const orderRef = (orderId: string) => adminDb.collection('orders').doc(orderId);
export const docsRef = (orderId: string, accessKey: string) => orderRef(orderId).collection('nfeDocs').doc(accessKey);
export const counterRef = () => adminDb.collection('secureConfig').doc('nfeNumeracao');

/**
 * Chave dos links da nota. Sem ela (variável faltando ou curta), nenhum link
 * é gerado nem aceito. Antes a chave caía para texto vazio, e qualquer um
 * assinava o link da DANFE de qualquer pedido (nome, CPF e endereço).
 */
function docSecret(): string | null {
  const secret = process.env.STAFF_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

/** Assinatura do link público da DANFE/XML de um pedido ('' sem a chave). */
export function nfeDocToken(orderId: string, env: NfeEnvironment): string {
  const secret = docSecret();
  if (!secret) return '';
  return createHmac('sha256', secret).update(`nfe-doc:${orderId}:${env}`).digest('base64url').slice(0, 32);
}
export function checkDocToken(orderId: string, env: NfeEnvironment, token: string): boolean {
  const expected = Buffer.from(nfeDocToken(orderId, env));
  const got = Buffer.from(token);
  return expected.length > 0 && expected.length === got.length && timingSafeEqual(expected, got);
}

export async function writeRecord(
  orderId: string,
  env: NfeEnvironment,
  patch: Partial<NfeRecord>,
  slot = nfeField(env),
  orderFields: Record<string, unknown> = {},
) {
  const field = slot;
  const update: Record<string, unknown> = { ...orderFields, [`${field}.updatedAt`]: new Date().toISOString() };
  for (const [k, v] of Object.entries(patch)) update[`${field}.${k}`] = v === undefined ? FieldValue.delete() : v;
  // Nota de devolução fica num mapa (nfeDev.<troca>), que não dá para buscar:
  // a marca no pedido deixa o aviso de número parado achar a rejeitada.
  if (env === 'producao' && slot.startsWith('nfeDev.') && patch.status === 'erro') update.nfeDevErro = true;
  await orderRef(orderId).update(update);
}

export async function notify(orderId: string, env: NfeEnvironment, message: string) {
  if (env !== 'producao') return;
  Sentry.captureMessage('nfe: atenção', { level: 'warning', extra: { orderId, message } });
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'nfe_error',
      orderId,
      message: `Nota fiscal do pedido #${orderId.slice(-8).toUpperCase()}: ${message.slice(0, 300)}`,
      url: `/painel/pedidos/${orderId}`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});
}

export async function loadCustomer(order: FirebaseFirestore.DocumentData) {
  const uid = order.userId as string | undefined;
  const user = withPii(uid ? (await adminDb.collection('users').doc(uid).get()).data() : {});
  let email = (user.email as string | undefined) || (order.customerEmail as string | undefined);
  if (!email && uid) {
    email = await adminAuth.getUser(uid).then(
      u => u.email,
      () => undefined,
    );
  }
  return {
    name: String(user.name ?? user.displayName ?? order.customerName ?? ''),
    cpf: String(user.cpf ?? ''),
    email,
    phone: user.phone as string | undefined,
  };
}

export async function loadContext() {
  const cert = await loadCertificate();
  const config = nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>);
  const validTo = cert?.info?.validTo;
  return {
    cert: cert ? ({ pfx: cert.pfx, password: cert.password } as SefazCert) : null,
    config,
    vencido: !!validTo && Date.parse(validTo) < Date.now() ? validTo : null,
  };
}

/**
 * Certificado vencido: a biblioteca nem carrega, e o erro voltava como
 * "Rejeitada pela SEFAZ", com um número de nota gasto em cada pedido.
 * Para antes de reservar número.
 */
export function assertCertificateNotExpired(expiredAt: string | null) {
  if (!expiredAt) return;
  const day = new Date(expiredAt).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE });
  throw new NfeError(
    `O certificado digital venceu em ${day}. Importe o novo em Configurações > Nota fiscal para emitir notas.`,
  );
}

const norm = (v: unknown) => foldText(String(v ?? '')).trim();
/** Cliente da mesma cidade da loja: o código IBGE já é conhecido (sem consulta). */
function sameCityCode(addr: { city?: string; state?: string } | undefined, config: NfeConfig): string | null {
  return addr && norm(addr.city) === norm(config.municipio) && norm(addr.state) === norm(config.ufEmitente)
    ? config.codMunicipio
    : null;
}

/** Município do cliente: o da nota já montada, o da loja ou o da consulta do CEP. */
export async function destinationMunicipality(
  current: NfeRecord | undefined,
  addr: { cep?: string; city?: string; state?: string } | undefined,
  config: NfeConfig,
): Promise<CepMunicipality> {
  const known = current?.cMunDest ?? sameCityCode(addr, config);
  return known ? { ibge: known } : municipalityFromCep(addr?.cep ?? '', addr?.state ?? '');
}

/**
 * Pedido com nota de produção registrada sai da fila do cron (nfePendente,
 * marcado no pagamento): a partir daí o cron não precisa mais lê-lo.
 */
export const withoutPendingMarker = (env: NfeEnvironment) =>
  env === 'producao' ? { nfePendente: FieldValue.delete() } : {};

/** Onde fica a nota de devolução de uma troca/devolução, dentro do pedido. */
export const nfeDevSlot = (env: NfeEnvironment, returnId: string) =>
  `${env === 'producao' ? 'nfeDev' : 'nfeDevTeste'}.${returnId}`;
