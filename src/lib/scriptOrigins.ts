/**
 * Origens de onde o site aceita carregar script. Usada no script-src da CSP
 * (src/proxy.ts) e na política de Trusted Types (TrustedTypesScript), para
 * as duas listas nunca divergirem.
 */
export const SCRIPT_ORIGINS = [
  'https://apis.google.com',
  'https://www.gstatic.com',
  'https://www.google.com',
  'https://www.recaptcha.net',
  'https://accounts.google.com',
  'https://www.googletagmanager.com',
  'https://connect.facebook.net',
  // abacatepay.js redireciona para www e para o CDN deles (assets): a CSP
  // confere cada endereço do redirecionamento.
  'https://abacatepay.com',
  'https://www.abacatepay.com',
  'https://assets.abacatepay.com',
  'https://challenges.cloudflare.com',
  // Web Analytics da Cloudflare: a própria Cloudflare injeta o beacon nas páginas.
  'https://static.cloudflareinsights.com',
  // Selo do Trustpilot no rodapé (components/layout/TrustpilotWidget.tsx).
  'https://widget.trustpilot.com',
] as const;

/** Checkout: o cartão da AbacatePay carrega scripts de domínios que ela não publica. */
export const isCheckoutPath = (pathname: string) => pathname === '/checkout' || pathname.startsWith('/checkout/');
