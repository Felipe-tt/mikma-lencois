/**
 * Navegador embutido de app (Instagram, Facebook, Messenger, TikTok, LinkedIn,
 * Snapchat, Line e a WebView genérica do Android). O Google recusa o login
 * dentro deles (erro disallowed_useragent): a tela de entrar troca o botão
 * do Google por uma dica para abrir a página no navegador.
 */
const APPS =
  /\b(Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|musical_ly|BytedanceWebview|TikTok|LinkedInApp|Snapchat|Line\/)/i;

export function navegadorInterno(userAgent: string): boolean {
  if (!userAgent) return false;
  if (APPS.test(userAgent)) return true;
  // WebView do Android: "; wv)" no user agent (o Chrome de verdade não tem).
  return /Android/.test(userAgent) && /;\s*wv\)/.test(userAgent);
}
