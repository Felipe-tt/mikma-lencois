import { isValidCpf, isValidPhone, onlyDigits } from '@/lib/shared/masks';

export interface Pagador {
  name: string;
  email: string;
  taxId: string;
  cellphone: string;
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Quem paga, lido do cadastro (conta ou convidado, com o CPF e o telefone já
 * abertos por withPii). O nome segue a mesma ordem do pedido (orderCustomer):
 * o "name" que o checkout grava vem antes do displayName do cadastro.
 * Campo inválido vem vazio: quem chama decide se cobra sem ele.
 */
export function pagadorDoCadastro(perfil: Record<string, unknown>, emailReserva?: string): Pagador {
  const cpf = onlyDigits(texto(perfil.cpf));
  const phone = onlyDigits(texto(perfil.phone));
  return {
    name: (texto(perfil.name) || texto(perfil.displayName)).slice(0, 150),
    email: texto(perfil.email) || texto(emailReserva),
    taxId: isValidCpf(cpf) ? cpf : '',
    cellphone: isValidPhone(phone) ? phone : '',
  };
}

/** O PIX só leva o cliente se tiver tudo (a AbacatePay recusa incompleto). */
export function pagadorCompleto(p: Pagador): Pagador | undefined {
  return p.name && p.email && p.taxId && p.cellphone ? p : undefined;
}
