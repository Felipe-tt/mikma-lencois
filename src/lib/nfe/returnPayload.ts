import type { NfeConfig } from './config';
import { amounts, buildNfe, type NfeCustomer, type NfeIdentity, type NfeOrder, type NfeOrderItem } from './payload';
import { apportion, type IbsCbsSN } from './payloadParts';

// NF-e de devolução (entrada) da troca: espelha a nota da venda.

/**
 * Quanto as peças valeram na nota da venda: preço menos a parte do desconto
 * mais a parte do acréscimo do cartão, por linha, proporcional à quantidade
 * que voltou (sem o frete). Peça que não está no pedido vai pelo preço.
 */
export function soldAmount(order: NfeOrder, soldItems: NfeOrderItem[]): number {
  const a = amounts(order);
  const discounts = apportion(a.discountCents, a.gross);
  const others = apportion(Math.max(0, a.otherCents), a.gross);
  return soldItems.reduce((total, p) => {
    const i = order.items.findIndex(v => v.sku === p.sku);
    const line = order.items[i];
    if (!line || line.quantity <= 0) return total + p.unitPrice * p.quantity;
    const net = a.gross[i] - discounts[i] + others[i];
    return total + Math.round((net * Math.min(p.quantity, line.quantity)) / line.quantity);
  }, 0);
}

interface ReturnNfeInput {
  /** Peças que voltaram, com o preço da venda. */
  items: NfeOrderItem[];
  /** Valor devolvido ao cliente (centavos). */
  valorCents: number;
  /** Voltou o pedido inteiro: o frete da venda entra na devolução. */
  inteira: boolean;
  /** Chave da nota da venda. */
  refChave: string;
  /** Referência para as informações complementares. */
  returnId: string;
  /**
   * IBS/CBS dos itens da nota da venda (ibsCbsFromInvoice), que a devolução
   * espelha. Sem o conteúdo da venda: undefined, e vale a configuração.
   */
  espelho?: Map<string, IbsCbsSN | null>;
}

/**
 * Nota de devolução de venda (entrada das peças devolvidas pelo cliente),
 * referenciando a nota da venda. Mesmo emitente e mesmo cliente; CFOP,
 * CSOSN e natureza da devolução vêm das configurações (confirme com a
 * contabilidade). Sem pagamento (tPag 90).
 */
export function buildReturnNfe(
  order: NfeOrder,
  dev: ReturnNfeInput,
  customer: NfeCustomer,
  config: NfeConfig,
  id: NfeIdentity,
) {
  const productsCents = dev.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const shippingCents = dev.inteira ? Math.max(0, order.shippingCents ?? 0) : 0;
  const gross = productsCents + shippingCents;
  const pseudo: NfeOrder = {
    ...order,
    items: dev.items,
    productsCents,
    shippingCents,
    // O que não voltou (desconto da venda) entra como desconto; o que voltou a
    // mais (juros do cartão) como outras despesas, igual à nota da venda.
    discountCents: Math.max(0, gross - dev.valorCents),
    pixDiscountCents: 0,
    couponDiscountCents: 0,
    totalCents: dev.valorCents,
  };
  const devConfig: NfeConfig = {
    ...config,
    cfopInterno: config.devCfopInterno,
    cfopInterestadual: config.devCfopInterestadual,
    csosn: config.devCsosn,
    naturezaOperacao: config.devNaturezaOperacao,
    infoAdicional: `${config.infoAdicional} Devolução de venda referente à NF-e ${dev.refChave}.`,
    // Tributos aproximados (Lei 12.741) são da venda ao consumidor, não da devolução.
    tributosAprox: null,
  };
  const built = buildNfe(pseudo, customer, devConfig, id, { espelho: dev.espelho });
  const inf = built.nfe.NFe.infNFe as Record<string, unknown> & {
    ide: Record<string, unknown>;
    transp: unknown;
    pag: unknown;
  };
  inf.ide = { ...inf.ide, tpNF: 0, finNFe: 4, indPres: 9, NFref: { refNFe: dev.refChave } };
  inf.transp = { modFrete: 9 };
  inf.pag = { detPag: { tPag: '90', vPag: '0.00' } };
  return built;
}
