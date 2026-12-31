import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { BASE_URL, STORE_NAME } from '@/lib/email/layout';
import { optOut, readUnsubscribeToken, UNSUBSCRIBE_PATH } from '@/lib/email/unsubscribe';
import { rateLimit } from '@/lib/platform/rateLimit';
import { getClientIp } from '@/lib/platform/security';
import { escapeHtml } from '@/lib/shared/html';

/**
 * Descadastro dos e-mails não essenciais (lib/email/unsubscribe.ts).
 *
 * GET (o link do rodapé) só mostra a página com o botão: antivírus e
 * pré-visualizações abrem os links do e-mail sozinhos e descadastrariam a
 * pessoa sem ela saber. O POST descadastra: é o botão da página e também o
 * "cancelar inscrição" do Gmail e do Outlook (RFC 8058), que chega sem
 * cookie nem Origin. Quem autoriza é a assinatura do token.
 */

function page(title: string, body: string, status = 200): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)} | ${STORE_NAME}</title></head>
<body style="margin:0;padding:48px 16px;background:#F5F0EB;color:#1E1208;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
<main style="max-width:480px;margin:0 auto;background:#fff;border-top:3px solid #C4714A;border-radius:0 0 16px 16px;padding:32px 28px;">
<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-weight:normal;font-size:24px;">${escapeHtml(title)}</h1>
${body}
<p style="margin:24px 0 0;font-size:14px;"><a href="${BASE_URL}" style="color:#9A4A28;">Voltar para a loja</a></p>
</main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' },
  });
}

const P = (text: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${text}</p>`;

const invalid = () =>
  page(
    'Link inválido',
    P(
      'Este link de descadastro não é válido. Se quiser parar de receber nossos e-mails, responda qualquer um deles pedindo.',
    ),
    400,
  );

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('t') ?? '';
  if (!readUnsubscribeToken(token)) return invalid();
  return page(
    'Parar de receber e-mails',
    P(
      'Falta um toque: confirme abaixo para parar de receber lembretes de avaliação e avisos de produto que voltou ao estoque.',
    ) +
      P('E-mails sobre os seus pedidos, pagamentos e a segurança da sua conta continuam chegando.') +
      `<form method="post" action="${UNSUBSCRIBE_PATH}?t=${encodeURIComponent(token)}" style="margin:20px 0 0;">
<button type="submit" style="padding:14px 28px;border:0;border-radius:999px;background:#1E1208;color:#fff;font-size:15px;font-weight:bold;cursor:pointer;">Não quero mais receber</button>
</form>`,
  );
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!(await rateLimit(`email-optout:${ip}`, 20, 60_000))) {
    return page('Muitas tentativas', P('Tente de novo em alguns minutos.'), 429);
  }
  const id = readUnsubscribeToken(req.nextUrl.searchParams.get('t') ?? '');
  if (!id) return invalid();
  try {
    await optOut(id);
  } catch (err) {
    console.error('[descadastrar] falha ao gravar', err);
    return page('Não deu certo', P('Não conseguimos registrar agora. Tente de novo em alguns minutos.'), 503);
  }
  return page(
    'Pronto, descadastrado',
    P('Você não vai mais receber lembretes de avaliação nem avisos de produto que voltou ao estoque.') +
      P('E-mails sobre os seus pedidos, pagamentos e a segurança da sua conta continuam chegando.'),
  );
}
