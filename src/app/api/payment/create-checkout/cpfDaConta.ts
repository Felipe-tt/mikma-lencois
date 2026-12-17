import { isValidCpf, onlyDigits } from '@/lib/masks';

export type CpfDaConta =
  | { ok: true; taxId: string }
  | { ok: false; status: 400 | 409; code: 'CPF_REQUIRED' | 'CPF_MISMATCH'; error: string };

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
    return { ok: false, status: 400, code: 'CPF_REQUIRED', error: 'Informe o seu CPF nos dados pessoais e tente de novo.' };
  }
  if (onlyDigits(informado) !== cpf) {
    return { ok: false, status: 409, code: 'CPF_MISMATCH', error: 'O CPF do pagamento não é o mesmo do seu cadastro. Confira o CPF nos dados pessoais e tente de novo.' };
  }
  return { ok: true, taxId: cpf };
}
