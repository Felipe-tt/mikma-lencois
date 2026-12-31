import { createHash } from 'node:crypto';

import { connection } from 'next/server';

import { getAgentCatalog, brl, SITE_URL } from '@/lib/catalog/agentCatalog';
import { emptyCatalogResponse } from '@/lib/catalog/emptyCatalog';
import { feedDescription, feedTitle } from '@/lib/catalog/feedText';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { listedPriceCents } from '@/lib/payments/orderPricing';
import { getSettings, getPauseNoticeNow } from '@/lib/settings/settings';
import { escapeXml } from '@/lib/shared/html';
import { foldText } from '@/lib/shared/text';
import {
  linesForProduct,
  packageContents,
  packageLineText,
  parseTable,
  type PackageLine,
} from '@/lib/shipping/packageContents';

// Merchant Center aceita até 150 caracteres no título e 5000 na descrição.
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Feed de produtos do Google Merchant Center (RSS 2.0 com o namespace g:),
 * uma entrada por variação. Alimenta as listagens gratuitas do Google
 * Shopping e os assistentes do Google. Cadastro: Merchant Center >
 * Produtos > Fontes de dados > adicionar por URL.
 */
const plain = (t: string) => foldText(t).trim();

/**
 * A foto passa por /feed/foto, que aumenta as pequenas até o mínimo do
 * Google. O v= muda quando a foto do cadastro muda, para o Google buscar de novo.
 */
const photo = (id: string, i: number, src: string) =>
  `${SITE_URL}/feed/foto/${encodeURIComponent(id)}/${i}?v=${createHash('sha256').update(src).digest('hex').slice(0, 10)}`;

/** A linha da tabela deste tamanho. Sem linha do tamanho certo, nada (melhor que medida errada). */
function contentsLine(
  lines: PackageLine[],
  p: { category: string; fronhaCount?: number },
  v: { size: string; sizeKey: string },
): PackageLine | undefined {
  const found = linesForProduct(lines, {
    category: p.category,
    sizes: [v.sizeKey, v.size].filter(Boolean),
    fronhaCount: p.fronhaCount,
  });
  if (plain(p.category).startsWith('fronha')) return found[0];
  const wanted = new Set([plain(v.size), plain(v.sizeKey)].filter(Boolean));
  return found.find(l => wanted.has(plain(l.size)));
}

export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  const [products, s, paused] = await Promise.all([getAgentCatalog(), getSettings(), getPauseNoticeNow()]);
  if (products.length === 0) return emptyCatalogResponse();
  // O que vem no pacote de cada tamanho (tabela das Configurações), para a descrição.
  const { columns, rows } = parseTable(s.sizeGuideColumns, s.sizeGuideRows);
  const lines = packageContents(columns, rows);
  // Preço do cartão, o maior na página do produto: o Google reprova preço
  // diferente do que a página mostra. Sem sale_price: o desconto do PIX não
  // vale para todo pagamento, e o Google exige promoção aberta a todos.
  const cardFees = publicCardFees(s);
  const items = products.flatMap(p => {
    const price = listedPriceCents(p.priceCents, cardFees);
    const variants =
      p.variants.length > 0 ? p.variants : [{ sku: p.id, size: '', sizeKey: '', color: '', inStock: false }];
    return variants.map(v => {
      const title = feedTitle({
        name: p.name,
        category: p.category,
        size: v.size,
        color: v.color,
        material: p.material,
        composition: p.composition,
      });
      const line = contentsLine(lines, p, v);
      const description = feedDescription({
        title,
        description: p.description,
        composition: p.composition,
        yarnCount: p.yarnCount,
        contents: line ? packageLineText(line) : undefined,
      });
      // Compras pausadas no painel: o Google não mostra o que não dá para comprar agora.
      const inStock = v.inStock && !paused;
      const extra = p.images
        .slice(1, 11)
        .map((u, i) => `<g:additional_image_link>${escapeXml(photo(p.id, i + 1, u))}</g:additional_image_link>`)
        .join('');
      return `<item>
<g:id>${escapeXml(v.sku)}</g:id>
<g:item_group_id>${escapeXml(p.id)}</g:item_group_id>
<g:title>${escapeXml(title)}</g:title>
<g:description>${escapeXml(clip(description, 5000))}</g:description>
<g:link>${escapeXml(p.url)}</g:link>
${p.images[0] ? `<g:image_link>${escapeXml(photo(p.id, 0, p.images[0]))}</g:image_link>` : ''}${extra}
<g:availability>${inStock ? 'in_stock' : 'out_of_stock'}</g:availability>
<g:price>${brl(price)} BRL</g:price>
<g:condition>new</g:condition>${p.weightKg ? `\n<g:shipping_weight>${p.weightKg} kg</g:shipping_weight>` : ''}
<g:brand>Mikma Lençóis</g:brand>
<g:identifier_exists>no</g:identifier_exists>
<g:google_product_category>Home &amp; Garden &gt; Linens &amp; Bedding &gt; Bedding</g:google_product_category>
<g:product_type>${escapeXml(p.category)}</g:product_type>
<g:material>${escapeXml(p.composition)}</g:material>
${v.size ? `<g:size>${escapeXml(v.size)}</g:size>` : ''}${v.color ? `<g:color>${escapeXml(v.color)}</g:color>` : ''}
</item>`;
    });
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>Mikma Lençóis</title>
<link>${SITE_URL}</link>
<description>Lençóis, fronhas e jogos de cama de malha 100% algodão</description>
${items.join('\n')}
</channel>
</rss>`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600' },
  });
}
