/**
 * Verificação em duas etapas da equipe (vendedor e admin).
 *
 * Vale como segundo fator, só nesta sessão (vem no próprio token de ID):
 * - login com senha ou Google + código de um app autenticador APROVADO:
 *   o fator usado (firebase.second_factor_identifier) está na lista do
 *   claim mfaOk, que só o servidor grava (ver lib/staff/staffTotp.ts). O Firebase
 *   deixa qualquer um com a senha cadastrar um TOTP pelo SDK, sem passar
 *   pelo site; sem a lista, esse TOTP valia como segunda etapa;
 * - login com passkey (token próprio com passkey: true, ver lib/auth/passkeys.ts).
 */
export interface MfaClaims {
  passkey?: unknown;
  mfaOk?: unknown;
  firebase?: { sign_in_provider?: string; sign_in_second_factor?: string; second_factor_identifier?: string };
}

/** Claim com os ids dos fatores aprovados (mesmo nome em firestore.rules e storage.rules). */
export const APPROVED_FACTORS_CLAIM = 'mfaOk';

/**
 * TOTP cadastrado antes desta data vale sem aprovação (quem já usava o app
 * autenticador antes da trava continua entrando). Ver lib/staff/staffTotp.ts.
 */
export const TOTP_CUTOFF_MS = Date.parse('2026-12-22T00:00:00Z');

/** O token usou um segundo fator do Firebase (aprovado ou não). */
export function usedFirebaseSecondFactor(decoded: MfaClaims): boolean {
  return !!decoded.firebase?.sign_in_second_factor && !!decoded.firebase?.second_factor_identifier;
}

export function approvedFactorIds(claims: object | undefined | null): string[] {
  const list = (claims as { mfaOk?: unknown } | null | undefined)?.mfaOk;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

export function hasSecondFactor(decoded: MfaClaims): boolean {
  if (usedFirebaseSecondFactor(decoded)) {
    return approvedFactorIds(decoded).includes(decoded.firebase!.second_factor_identifier!);
  }
  return decoded.firebase?.sign_in_provider === 'custom' && decoded.passkey === true;
}

/**
 * Papel do token para checar permissão: equipe sem a segunda etapa nesta
 * sessão conta como sem papel. Toda rota que lê o papel direto do token
 * (em vez de verifyAuth) passa por aqui, senão quem tem só a senha de
 * alguém da equipe chamaria a API sem a passkey.
 */
export function effectiveRole(claims: MfaClaims & { role?: unknown }): string {
  const role = typeof claims.role === 'string' ? claims.role : '';
  if ((role === 'seller' || role === 'admin') && !hasSecondFactor(claims)) return '';
  return role;
}
