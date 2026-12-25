import { revalidatePath, revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { revalidateProduct } from '@/lib/catalog/revalidateProduct';
import { revalidarEstoque } from '@/lib/inventory/revalidarEstoque';
import { readJson } from '@/lib/platform/body';
import { verifyAuth, limitPerMinute } from '@/lib/platform/security';
import { clearSettingsCache } from '@/lib/settings/settings';

/**
 * Revalida as páginas públicas da loja (ISR) depois de uma mudança de
 * configuração/aparência salva pelo painel.
 *
 * Sem isso, mudanças salvas direto no Firestore pelo client SDK (sem
 * passar por uma rota de API) nunca disparam a regeneração das páginas
 * estáticas, o site continua servindo a versão antiga até o intervalo
 * de revalidate de cada página expirar sozinho (15min na home, até 24h
 * em /sobre, /termos, /privacidade). Pro admin, isso parecia "a
 * mudança nunca aparece no site".
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const body = (await readJson(req).catch(() => null)) as { productId?: unknown; estoque?: unknown } | null;

  // Com { estoque: [ids] }: o painel mexeu no estoque direto no Firestore
  // (venda no balcão, contagem, troca). Só limpa a página desses produtos,
  // com limite próprio: o balcão registra várias vendas por minuto.
  if (Array.isArray(body?.estoque)) {
    const limited = await limitPerMinute(req, 'revalidar-estoque', auth.decoded.uid, 60);
    if (limited) return limited;
    revalidarEstoque(body.estoque.slice(0, 100).filter((id): id is string => typeof id === 'string'));
    return NextResponse.json({ ok: true });
  }

  const limited = await limitPerMinute(req, 'revalidate', auth.decoded.uid, 15);
  if (limited) return limited;

  // Com { productId }: só as páginas que mostram aquele produto (o
  // formulário de produto do painel grava direto no Firestore).
  if (typeof body?.productId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(body.productId)) {
    revalidateProduct(body.productId);
    return NextResponse.json({ ok: true });
  }

  // 'layout' revalida a rota e tudo abaixo dela, cobre páginas dinâmicas
  // (ex: /produtos/[slug]) sem precisar listar cada uma individualmente.
  revalidatePath('/', 'layout');
  revalidateTag('settings', { expire: 0 });
  // Cache de 1 min do getSettings (frete, desconto PIX nas rotas da API):
  // nesta instância vale na hora; na outra, no fim do minuto.
  clearSettingsCache();
  revalidateTag('products', { expire: 0 });

  return NextResponse.json({ ok: true });
}
