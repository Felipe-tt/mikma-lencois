import { connection } from 'next/server';

import { getAgentCatalog, SITE_URL } from '@/lib/catalog/agentCatalog';
import { emptyCatalogResponse } from '@/lib/catalog/emptyCatalog';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { computePixDiscountCents, listedPriceCents } from '@/lib/payments/orderPricing';
import { getSettings, getPauseNoticeNow } from '@/lib/settings/settings';
import { formatCurrency } from '@/lib/utils/format';

/**
 * /llms.txt (https://llmstxt.org): resumo da loja em Markdown para
 * assistentes de IA, com o catálogo atual e onde estão as regras.
 */
export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  const [products, s, paused] = await Promise.all([getAgentCatalog(), getSettings(), getPauseNoticeNow()]);
  if (products.length === 0) return emptyCatalogResponse();
  // Os mesmos preços da página do produto: cartão em destaque, PIX ao lado.
  const cardFees = publicCardFees(s);
  const prices = (cents: number) =>
    `${formatCurrency(listedPriceCents(cents, cardFees))} no cartão ou ${formatCurrency(cents - computePixDiscountCents(cents, s))} no PIX`;
  const byCategory = new Map<string, typeof products>();
  for (const p of products) byCategory.set(p.category, [...(byCategory.get(p.category) ?? []), p]);

  const sections = [...byCategory].map(([category, list]) =>
    [
      `## ${category}`,
      '',
      ...list.map(p => {
        // Compras pausadas no painel: nada disponível, como no feed do Google.
        const sizes = paused ? [] : [...new Set(p.variants.filter(v => v.inStock).map(v => v.size))];
        let stock = 'compras pausadas no momento';
        if (!paused) stock = sizes.length > 0 ? `tamanhos disponíveis: ${sizes.join(', ')}` : 'esgotado no momento';
        return `- [${p.name}](${p.url}): ${prices(p.priceCents)}, ${stock}`;
      }),
    ].join('\n'),
  );

  const body = `# Mikma Lençóis

> Loja de Blumenau (SC) de lençóis, fronhas e jogos de cama, todos de malha 100% algodão. Vende pelo site para todo o Brasil, com entrega local rápida em Blumenau.

- Pagamento: PIX (com desconto a partir de um valor mínimo) ou cartão de crédito parcelado, direto no site.
- Entrega: motoboy em Blumenau e frete com rastreio para todo o Brasil; o valor aparece no carrinho pelo CEP.
- Trocas e devoluções: 7 dias, peças sem lavar e sem usar; defeito: 90 dias; detalhes em [Trocas e devoluções](${SITE_URL}/trocas-e-devolucoes).
- Medidas: confira a altura do colchão no [Guia de tamanhos](${SITE_URL}/guia-de-tamanhos) antes de escolher.
- Catálogo completo em JSON: [catalogo.json](${SITE_URL}/catalogo.json)

${sections.join('\n\n')}

## Opcional

- [Sobre a Mikma](${SITE_URL}/sobre)
- [Política de privacidade](${SITE_URL}/privacidade)
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600' },
  });
}
