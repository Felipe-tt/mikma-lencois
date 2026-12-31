import { isValidCpf as isValidCpfLib, isValidPhone as isValidBrPhone } from '@brazilian-utils/brazilian-utils';

/** Aplica máscara de CEP: 00000-000 */
export function maskCep(v: string): string {
  const d = onlyDigits(v).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

/** Aplica máscara de CPF: 000.000.000-00 */
export function maskCpf(v: string): string {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Aplica máscara de CNPJ: 00.000.000/0000-00 */
export function maskCnpj(v: string): string {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Aplica máscara de telefone: (00) 00000-0000 ou (00) 0000-0000 */
export function maskPhone(v: string): string {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Celular colado ou preenchido pelo navegador com o +55 (ou com o 0 da
 *  operadora): sem tirar isso, "+55 47 99999-0000" virava "(55) 47999-9000". */
export function phoneDigits(v: string): string {
  let d = onlyDigits(v);
  if ((d.length > 11 && d.startsWith('55')) || /^\s*\+\s*55/.test(v)) d = d.slice(2);
  if (d.length > 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export const phoneMask = (v: string) => maskPhone(phoneDigits(v));

/** Telefone para mostrar ao cliente: (47) 99999-0000, sem o 55 do Brasil. */
export function displayPhone(v: string): string {
  const d = onlyDigits(v).replace(/^55(?=\d{10,11}$)/, '');
  // DDD vai de 11 a 99: 0800 e afins ficam como vieram.
  return (d.length === 10 || d.length === 11) && d[0] !== '0' ? maskPhone(d) : v.trim();
}

/** Telefone no formato E.164 (+55...), o que a Uber pede. */
export function toE164Phone(v: string): string {
  const d = onlyDigits(v);
  return d.startsWith('55') ? `+${d}` : `+55${d}`;
}

/** Extrai só dígitos */
export function onlyDigits(v: string): string {
  return v.replace(/\D/g, '');
}

/** Valida CPF (dígitos verificadores), via brazilian-utils. Única regra de CPF do site. */
export function isValidCpf(v: string): boolean {
  return isValidCpfLib(onlyDigits(v));
}

/** Valida CNPJ (dígitos verificadores) */
export function isValidCnpj(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (base: string, weights: number[]) => {
    const sum = base.split('').reduce((acc, digit, i) => acc + parseInt(digit) * weights[i], 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calc(d.slice(0, 12), w1);
  if (d1 !== parseInt(d[12])) return false;
  const d2 = calc(d.slice(0, 13), w2);
  return d2 === parseInt(d[13]);
}

/** Valida CEP (8 dígitos) */
export function isValidCep(v: string): boolean {
  return onlyDigits(v).length === 8;
}

/** Telefone sem o 55 do Brasil: DDD + número. */
export function nationalPhone(v: string): string {
  return onlyDigits(v).replace(/^55(?=\d{10,11}$)/, '');
}

/**
 * Telefone brasileiro: DDD que existe e número de celular ou fixo, com ou
 * sem o +55 (lista oficial do brazilian-utils). Única regra de telefone do
 * site: cadastro, checkout, perfil e Configurações.
 */
export function isValidPhone(v: string): boolean {
  return isValidBrPhone(nationalPhone(v));
}

export const BR_STATES = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
];
