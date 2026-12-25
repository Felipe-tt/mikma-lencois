import { isValidCpf, isValidPhone, onlyDigits } from '@/lib/shared/masks';

export interface Payer {
  name: string;
  email: string;
  taxId: string;
  cellphone: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Quem paga, lido do cadastro (conta ou convidado, com o CPF e o telefone já
 * abertos por withPii). O nome segue a mesma ordem do pedido (orderCustomer):
 * o "name" que o checkout grava vem antes do displayName do cadastro.
 * Campo inválido vem vazio: quem chama decide se cobra sem ele.
 */
export function payerFromProfile(profile: Record<string, unknown>, fallbackEmail?: string): Payer {
  const cpf = onlyDigits(text(profile.cpf));
  const phone = onlyDigits(text(profile.phone));
  return {
    name: (text(profile.name) || text(profile.displayName)).slice(0, 150),
    email: text(profile.email) || text(fallbackEmail),
    taxId: isValidCpf(cpf) ? cpf : '',
    cellphone: isValidPhone(phone) ? phone : '',
  };
}

/** O PIX só leva o cliente se tiver tudo (a AbacatePay recusa incompleto). */
export function completePayer(p: Payer): Payer | undefined {
  return p.name && p.email && p.taxId && p.cellphone ? p : undefined;
}
