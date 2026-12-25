/**
 * Logística reversa pelo contrato dos Correios: troca ou devolução aprovada
 * no painel gera um código de postagem. O cliente leva o pacote a qualquer
 * agência, sem pagar (a loja paga no contrato), e os Correios mandam o
 * código por e-mail para ele. Sem Portal Postal.
 *
 * Testado no contrato real: PAC reverso (03301) aceita a pré-postagem com
 * `logisticaReversa: 'S'` e `dataValidadeLogReversa` em dd/MM/yyyy; o
 * remetente é o cliente (nome, CPF, e-mail e endereço) e o destinatário é
 * a loja. A resposta traz `codigoObjeto` e `emailLogisticaReversaEnviado`.
 */
import {
  cut,
  declarationItems,
  digits,
  addressLines,
  phoneFields,
  type Sender,
} from '@/lib/shipping/correiosPrepostagem';
import { packageFor } from '@/lib/shipping/shippingPricing';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Address, Order, ReturnRequest } from '@/types';

export const REVERSE_SERVICE = '03301'; // PAC reverso
/** Dias que o cliente tem para levar o pacote à agência. */
const REVERSE_DEADLINE_DAYS = 15;

export interface ReverseShipmentInfo {
  id: string;
  codigoObjeto: string;
  /** Último dia para postar (ISO, data). */
  validade: string;
  createdAt: string;
  /** Quando o cliente postou na agência (rastreio). */
  postadoEm?: string;
  /** Quando chegou de volta à loja (rastreio). */
  entregueEm?: string;
}

export interface ReverseCustomer {
  nome: string;
  cpf: string;
  email: string;
  telefone?: string;
  endereco: Address;
}

/** O que falta para gerar o código de devolução (vazio = pode gerar). */
export function reverseShipmentProblems(customer: ReverseCustomer, store: Sender): string[] {
  const p: string[] = [];
  if (cut(customer.nome, 50).length < 3) p.push('Falta o nome do cliente.');
  if (digits(customer.cpf).length !== 11) p.push('Falta o CPF do cliente (os Correios exigem na devolução).');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email)) {
    p.push('Falta o e-mail do cliente (é para onde os Correios mandam o código).');
  }
  const a = customer.endereco;
  if (!a || digits(a.cep).length !== 8 || !a.street || !a.neighborhood || !a.city || !a.state) {
    p.push('O endereço do cliente no pedido está incompleto.');
  }
  if (digits(store.cnpj).length !== 14 || digits(store.endereco.cep).length !== 8 || !store.endereco.street) {
    p.push('Faltam o CNPJ ou o endereço da loja (Configurações > Loja).');
  }
  return p;
}

/** dd/MM/yyyy, como a API pede. */
export function brDate(d: Date): string {
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
}

export function buildReverseShipment(
  returnRequest: Pick<ReturnRequest, 'id' | 'orderId' | 'items' | 'type'>,
  order: Pick<Order, 'items'>,
  customer: ReverseCustomer,
  store: Sender,
  opts: { weightKg: number; now?: Date },
) {
  const pkg = packageFor(opts.weightKg);
  const expiresAt = new Date((opts.now ?? new Date()).getTime() + REVERSE_DEADLINE_DAYS * 86_400_000);
  // Valor de cada item: o que o cliente pagou no pedido.
  const price = new Map(order.items.map(i => [i.sku, i.unitPrice]));
  const items = declarationItems(
    returnRequest.items.map(i => ({ nome: i.productName, quantidade: i.quantity, valor: price.get(i.sku) ?? 0 })),
    1,
  );
  return {
    body: {
      remetente: {
        nome: cut(customer.nome, 50),
        cpfCnpj: digits(customer.cpf),
        email: cut(customer.email, 255),
        ...phoneFields(customer.telefone),
        endereco: addressLines(customer.endereco),
      },
      destinatario: {
        nome: cut(store.nome, 50),
        cpfCnpj: digits(store.cnpj),
        ...phoneFields(store.telefone),
        ...(store.email ? { email: cut(store.email, 255) } : {}),
        endereco: { ...addressLines(store.endereco), regiao: '' },
      },
      codigoServico: REVERSE_SERVICE,
      pesoInformado: String(Math.max(300, Math.round(opts.weightKg * 1000))),
      codigoFormatoObjetoInformado: '2',
      comprimentoInformado: String(pkg.lengthCm),
      larguraInformada: String(pkg.widthCm),
      alturaInformada: String(pkg.heightCm),
      cienteObjetoNaoProibido: '1',
      logisticaReversa: 'S',
      dataValidadeLogReversa: brDate(expiresAt),
      itensDeclaracaoConteudo: items,
      observacao: cut(
        `${returnRequest.type === 'troca' ? 'Troca' : 'Devolucao'} pedido ${returnRequest.orderId.replace(/^ord_/, '').slice(0, 8).toUpperCase()}`,
        50,
      ),
      pedidoExternoOrigem: cut(returnRequest.id, 25),
    },
    // O mesmo dia mandado aos Correios (Brasília). Em UTC, depois das 21h
    // virava o dia seguinte e o cliente chegava na agência com o código vencido.
    validade: expiresAt.toLocaleDateString('en-CA', { timeZone: TIME_ZONE }),
  };
}
