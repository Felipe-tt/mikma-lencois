import { isValidCpf, onlyDigits } from '@/lib/masks';
import { pagadorDoCadastro, type Pagador } from '@/lib/orders/pagador';

export type CpfDaConta =
  { ok: true; taxId: string } | { ok: false; status: 400 | 409; code: 'CPF_REQUIRED' | 'CPF_MISMATCH'; error: string };

/**
 * O CPF da cobrança no cartão vem do cadastro (conta ou convidado), não do
 * corpo da chamada. Antes o servidor usava o que viesse no corpo: dava para
 * cobrar com um CPF diferente do da conta, passando por cima da trava do
 * CPF depois da primeira compra (lib/orders/cpfLock.ts). O do corpo só
 * serve para conferir: a página gerou o token do cartão com ele.
 */
export function cpfDaConta(salvo: unknown, informado: string): CpfDaConta {
  const cpf = typeof salvo === 'string' ? onlyDigits(salvo) : '';
  if (!cpf || !isValidCpf(cpf)) {
    return {
      ok: false,
      status: 400,
      code: 'CPF_REQUIRED',
      error: 'Informe o seu CPF nos dados pessoais e tente de novo.',
    };
  }
  if (onlyDigits(informado) !== cpf) {
    return {
      ok: false,
      status: 409,
      code: 'CPF_MISMATCH',
      error: 'O CPF do pagamento não é o mesmo do seu cadastro. Confira o CPF nos dados pessoais e tente de novo.',
    };
  }
  return { ok: true, taxId: cpf };
}

export type PagadorDaConta =
  | { ok: true; pagador: Pagador }
  | { ok: false; status: 400 | 409; code: 'CPF_REQUIRED' | 'CPF_MISMATCH' | 'PROFILE_INCOMPLETE'; error: string };

/**
 * Nome, CPF e celular da cobrança no cartão vêm todos do cadastro, como o
 * CPF (cpfDaConta). Antes o nome e o celular vinham do corpo da chamada:
 * a cobrança podia sair com dados diferentes dos do pedido. O checkout
 * grava o cadastro antes de pagar, então ele já tem o que a tela mostrou.
 */
export function pagadorDaConta(
  perfil: Record<string, unknown>,
  cpfInformado: string,
  emailReserva?: string,
): PagadorDaConta {
  const cpf = cpfDaConta(perfil.cpf, cpfInformado);
  if (!cpf.ok) return cpf;
  const pagador = pagadorDoCadastro(perfil, emailReserva);
  if (!pagador.name || !pagador.cellphone) {
    return {
      ok: false,
      status: 400,
      code: 'PROFILE_INCOMPLETE',
      error: 'Confira o nome e o celular nos dados pessoais e tente de novo.',
    };
  }
  return { ok: true, pagador: { ...pagador, taxId: cpf.taxId } };
}
