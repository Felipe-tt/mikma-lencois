import type { Address } from '@/types';

/** O que a busca do CEP respondeu: 'miss' = não existe, 'offline' = sem resposta. */
export type CepAnswer = Pick<Address, 'street' | 'neighborhood' | 'city' | 'state'> | 'miss' | 'offline';

export type CepNote = 'miss' | 'offline' | 'cidade';

/** Aviso embaixo do CEP quando falta algo para a pessoa preencher. */
export const CEP_NOTE: Record<CepNote, string> = {
  miss: 'Não achamos esse CEP. Confira os números ou preencha o endereço abaixo.',
  offline: 'Não deu para buscar o CEP agora. Preencha o endereço abaixo.',
  cidade: 'Esse CEP é da cidade toda. Preencha a rua e o bairro.',
};

/** O aviso que cabe para a resposta (null: achou a rua). */
export function cepNote(answer: CepAnswer): CepNote | null {
  if (typeof answer === 'string') return answer;
  return answer.street ? null : 'cidade';
}

/** De onde é o CEP procurado, para conferir com a UF que a pessoa deixou. */
export interface CepPlace {
  cep: string;
  city: string;
  state: string;
}

/**
 * UF corrigida à mão sobre um CEP errado: o frete saía para o lugar errado e a
 * nota não emitia. Cidade diferente passa (distrito tem outro nome).
 */
export function cepStateError(place: CepPlace | null, a: Address): string | undefined {
  if (!place?.state || !a.state || place.cep !== a.cep.replace(/\D/g, '') || place.state === a.state) return undefined;
  return `Esse CEP é de ${place.city}, ${place.state}. Confira o CEP ou a UF.`;
}

/**
 * Endereço depois da busca. `moved`: o que está na tela é de outro CEP. Rua
 * nova com o número e o complemento da casa antiga mandava o pacote para o
 * lugar errado, e com o CEP sem resposta ficava o endereço antigo inteiro.
 */
export function addressForCep(a: Address, answer: CepAnswer, moved: boolean): Address {
  if (answer === 'miss' || answer === 'offline') {
    const empty = { street: '', number: '', complement: '', neighborhood: '', city: '', state: '' };
    return moved ? { ...a, ...empty } : a;
  }
  const kept = moved ? { street: '', neighborhood: '' } : a;
  const street = answer.street || kept.street;
  // Mesma rua em outro CEP (corrigiu um dígito): o número digitado continua valendo.
  const sameHouse = !moved || (!!street && street === a.street);
  return {
    ...a,
    street,
    neighborhood: answer.neighborhood || kept.neighborhood,
    city: answer.city || a.city,
    state: answer.state || a.state,
    ...(sameHouse ? {} : { number: '', complement: '' }),
  };
}
