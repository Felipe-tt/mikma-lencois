import { onlyDigits } from '@/lib/shared/masks';

export interface CustomerData {
  name: string;
  cpf: string;
  phone: string;
  email: string;
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TAG: Record<string, { label: string; cls: string }> = {
  rapido: { label: 'Mais rápido', cls: 'bg-ink/[0.06] text-ink' },
  economico: { label: 'Econômico', cls: 'bg-clay/10 text-clay' },
};

export const STEP_LABELS = ['Identificação', 'Endereço', 'Entrega e pagamento'] as const;

// E-mail e aceite dos termos do convidado só vão para o servidor ao pagar.
// Sem guardar nesta aba, recarregar a página no endereço ou no pagamento
// voltava para a identificação com o e-mail em branco.
const GUEST_DRAFT_KEY = 'mikma-checkout-guest';
interface GuestDraft {
  email?: string;
  terms?: boolean;
}
export function readGuestDraft(): GuestDraft {
  try {
    const d = JSON.parse(sessionStorage.getItem(GUEST_DRAFT_KEY) ?? '{}') as GuestDraft;
    return { email: typeof d.email === 'string' ? d.email : '', terms: d.terms === true };
  } catch {
    return {};
  }
}
export function saveGuestDraft(patch: GuestDraft) {
  try {
    sessionStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify({ ...readGuestDraft(), ...patch }));
  } catch {
    /* sem storage: só não lembra depois de recarregar */
  }
}
export function clearGuestDraft() {
  try {
    sessionStorage.removeItem(GUEST_DRAFT_KEY);
  } catch {
    /* idem */
  }
}

/** Completa só os campos vazios: o que a pessoa digitou fica. */
export function fillBlanks<T extends { [K in keyof T]: string }>(typed: T, saved: Partial<T>): T {
  const out = { ...typed };
  for (const key of Object.keys(typed) as Array<keyof T>) {
    if (!typed[key].trim()) out[key] = saved[key] ?? typed[key];
  }
  return out;
}

/**
 * O endereço da tela ainda não é uma escolha: sem número, e com o CEP vazio,
 * igual ao salvo, ou o que veio do cálculo do frete no produto.
 */
export function addressUntouched(a: { cep: string; number: string }, savedCep: string, quotedCep: string): boolean {
  const cep = onlyDigits(a.cep);
  return !a.number.trim() && (!cep || cep === onlyDigits(savedCep) || cep === quotedCep);
}
