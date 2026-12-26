import { maskPhone, onlyDigits } from '@/lib/shared/masks';

export interface CustomerData {
  name: string;
  cpf: string;
  phone: string;
  email: string;
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Celular colado ou preenchido pelo navegador com o +55 (ou com o 0 da
 *  operadora): sem tirar isso, "+55 47 99999-0000" virava "(55) 47999-9000". */
export function phoneDigits(v: string): string {
  let d = onlyDigits(v);
  if ((d.length > 11 && d.startsWith('55')) || /^\s*\+\s*55/.test(v)) d = d.slice(2);
  if (d.length > 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export const phoneMask = (v: string) => maskPhone(phoneDigits(v));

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
