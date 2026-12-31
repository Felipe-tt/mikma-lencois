import { NextResponse, connection } from 'next/server';

import { getAgentCatalog, SITE_URL } from '@/lib/catalog/agentCatalog';
import { emptyCatalogResponse } from '@/lib/catalog/emptyCatalog';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { computePixDiscountCents, listedPriceCents } from '@/lib/payments/orderPricing';
import { getSettings, getPauseNoticeNow } from '@/lib/settings/settings';

/**
 * Catálogo em JSON para assistentes de compra e buscadores: produtos,
 * variações com disponibilidade, preços e as regras de pagamento e entrega.
 * A compra em si continua sendo pelo site.
 */
export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  const [products, s, paused] = await Promise.all([getAgentCatalog(), getSettings(), getPauseNoticeNow()]);
  if (products.length === 0) return emptyCatalogResponse();
  // Preço de uma unidade como a página mostra: o do cartão em destaque e o do PIX.
  const cardFees = publicCardFees(s);
  return NextResponse.json(
    {
      store: {
        name: 'Mikma Lençóis',
        url: SITE_URL,
        currency: 'BRL',
        country: 'BR',
        location: 'Blumenau, SC',
        material: 'Todos os produtos são de malha 100% algodão.',
        payment: {
          methods: ['pix', 'credit_card'],
          ...(s.pixDiscountThresholdCents > 0 && s.pixDiscountPct > 0
            ? { pixDiscount: { percent: s.pixDiscountPct, minProductsCents: s.pixDiscountThresholdCents } }
            : {}),
        },
        policies: {
          returns: `${SITE_URL}/trocas-e-devolucoes`,
          returnDays: 7,
          sizeGuide: `${SITE_URL}/guia-de-tamanhos`,
          privacy: `${SITE_URL}/privacidade`,
        },
      },
      // Compras pausadas no painel: como no feed do Google, nada aparece
      // disponível (o assistente mandaria o cliente para um checkout fechado).
      products: products.map(p => ({
        ...p,
        variants: paused ? p.variants.map(v => ({ ...v, inStock: false })) : p.variants,
        price: {
          amountCents: listedPriceCents(p.priceCents, cardFees),
          currency: 'BRL',
          pixAmountCents: p.priceCents - computePixDiscountCents(p.priceCents, s),
        },
        priceCents: undefined,
      })),
    },
    { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=600' } },
  );
}
