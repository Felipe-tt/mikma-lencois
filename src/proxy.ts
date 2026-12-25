import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { cspReportUrl } from '@/lib/platform/cspReport';
import { edgeHtmlCache } from '@/lib/platform/edgeCache';
import { cameThroughEdge, clientIpFromHeaders } from '@/lib/platform/ip';
import { maintenanceDocId, maintenanceExemptPath, pathOnly } from '@/lib/platform/maintenanceQueue';
import { SCRIPT_ORIGINS, isCheckoutPath } from '@/lib/platform/scriptOrigins';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staff/staffSession';

// Firebase Emulator Suite em desenvolvimento local e nos testes E2E, que
// rodam o build de produção com a CSP valendo (ver lib/firebase/client.ts).
// A variável só existe nesses ambientes, nunca no deploy.
const EMULATOR_CONNECT_SRC =
  process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1'
    ? ' http://127.0.0.1:9099 http://127.0.0.1:8080 ws://127.0.0.1:8080 http://127.0.0.1:9199'
    : '';

// ── Firestore REST (Edge Runtime não suporta Firebase Admin SDK) ──────────────

// Fica atrás do Firebase Hosting. Manutenção precisa valer o quanto antes pra
// TODA requisição a partir do toggle. (Havia um cache de 15s por instância
// antes; foi removido porque deixava o site visível por alguns segundos
// depois de ativar a manutenção.)
//
// Reintroduzimos um cache, mas bem mais curto (2s) e só em memória do
// isolate, não é um cache "pra economizar", é pra evitar que TODA
// requisição pague uma ida e volta ao Firestore antes de renderizar
// qualquer página (isso estava anulando boa parte do ganho do ISR/CDN e
// aumentando o custo de invocação). 2s é uma janela bem menor que os 15s
// que causaram o problema anterior, na prática, o pior caso é alguém ver
// o site por até 2s depois do toggle, contra os "zero cache" de antes.
// Se essa troca não for aceitável, é só zerar MAINTENANCE_CACHE_TTL_MS.
const MAINTENANCE_CACHE_TTL_MS = 2000;
let maintenanceCache: { value: boolean; expiresAt: number } | null = null;

// App Check nas leituras do proxy: sem o token, cada uma contava como acesso
// "de origem desconhecida" ao Firestore (eram a maior parte), e ligar a
// exigência do App Check derrubaria a manutenção e o fallback da Cloudflare.
// O token é emitido pelo próprio servidor (como em /api/app-check), vale 1 h
// e fica em memória; o firebase-admin só carrega na hora de emitir.
let proxyAppCheck: { token: string; expiresAt: number } | null = null;
let proxyAppCheckPending: Promise<void> | null = null;

async function firestoreHeaders(): Promise<HeadersInit> {
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  if (!appId || process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1') return {};
  if (!proxyAppCheck || proxyAppCheck.expiresAt - 5 * 60_000 < Date.now()) {
    proxyAppCheckPending ??= (async () => {
      try {
        const { getAdminAppCheck } = await import('@/lib/firebase/admin');
        const r = await getAdminAppCheck().createToken(appId, { ttlMillis: 60 * 60_000 });
        proxyAppCheck = { token: r.token, expiresAt: Date.now() + r.ttlMillis };
      } catch {
        // Sem token, a leitura vai sem ele (como antes), e tenta de novo na próxima.
      } finally {
        proxyAppCheckPending = null;
      }
    })();
    await proxyAppCheckPending;
  }
  return proxyAppCheck ? { 'X-Firebase-AppCheck': proxyAppCheck.token } : {};
}

async function fetchMaintenanceDoc(projectId: string): Promise<Response> {
  return fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/maintenance/status`,
    { signal: AbortSignal.timeout(3000), cache: 'no-store', headers: await firestoreHeaders() },
  );
}

async function getMaintenanceStatus(projectId: string): Promise<boolean> {
  const now = Date.now();
  if (maintenanceCache && maintenanceCache.expiresAt > now) {
    return maintenanceCache.value;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchMaintenanceDoc(projectId);
      if (!res.ok) continue;
      const data = await res.json();
      const active = data?.fields?.active?.booleanValue ?? false;
      maintenanceCache = { value: active, expiresAt: now + MAINTENANCE_CACHE_TTL_MS };
      return active;
    } catch {
      // tenta mais uma vez antes de desistir
    }
  }
  return false;
}

async function isIpReleased(projectId: string, docId: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/maintenance_queue/${docId}`,
      { signal: AbortSignal.timeout(3000), cache: 'no-store', headers: await firestoreHeaders() },
    );
    if (!res.ok) return false;
    const data = await res.json();
    return data?.fields?.released?.booleanValue ?? false;
  } catch {
    return false;
  }
}

// Fallback da Cloudflare: se ela cair, o workflow cloudflare-fallback.yml liga
// edge/status.bypass e tira o proxy dela do DNS, e os visitantes passam a
// chegar direto, sem o segredo. Só é lido quando chega requisição sem o
// segredo (no dia a dia, só robô tentando pular a Cloudflare), com cache de
// 30s, então não custa leitura. Se a leitura falhar, a trava continua.
const EDGE_BYPASS_CACHE_TTL_MS = 30000;
let edgeBypassCache: { value: boolean; expiresAt: number } | null = null;

async function isEdgeBypassActive(projectId: string): Promise<boolean> {
  const now = Date.now();
  if (edgeBypassCache && edgeBypassCache.expiresAt > now) return edgeBypassCache.value;
  let value = edgeBypassCache?.value ?? false;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/edge/status`,
      { signal: AbortSignal.timeout(3000), cache: 'no-store', headers: await firestoreHeaders() },
    );
    if (res.ok) value = (await res.json())?.fields?.bypass?.booleanValue === true;
    else if (res.status === 404) value = false;
  } catch {
    // mantém o último valor conhecido
  }
  edgeBypassCache = { value, expiresAt: now + EDGE_BYPASS_CACHE_TTL_MS };
  return value;
}

// Paths que só existem em varreduras automáticas de vulnerabilidade (não
// tem WordPress, PHP, ou XML-RPC nesse projeto). Rejeitar aqui, antes de
// qualquer leitura/escrita no Firestore ou lookup de geo, corta o custo
// desses scans a praticamente zero: é só um 404 estático, sem tocar em
// nada além do próprio isolate.
// Robôs de busca, para responder 503 durante a manutenção.
const SEARCH_BOT = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandex|baiduspider|applebot|slurp|petalbot/i;

const SCANNER_PATH_PATTERN =
  /^\/(wp-admin|wp-login|wp-content|wp-includes|wp-json|xmlrpc\.php|\.env|\.git|phpmyadmin|admin\.php|config\.php|_ignition|actuator|\.well-known\/traffic-advice)/i;

// ── Security headers (aplicados em todas as respostas) ───────────────────────

// Cartão no próprio site (abacatepay.js): o script da AbacatePay monta os
// campos do cartão e o desafio 3DS em iframes de quem processa o cartão e
// do banco emissor, domínios que a AbacatePay não publica. Só na página de
// checkout a política aceita qualquer origem https para script, iframe e
// rede; no resto do site continua fechada.
const CHECKOUT_PAYMENT_SRC = ' https:';

// A lista fechada do cartão, medida antes de valer: abacatepay.js carrega o
// rinne-js (quem processa o cartão), que monta os campos e o 3DS com o
// Evervault. Por enquanto vai só como Content-Security-Policy-Report-Only:
// o que ela bloquearia chega ao Sentry e a política aberta acima segue
// valendo. Sem relatório depois de pagamentos de verdade (com 3DS), ela
// troca a aberta.
const CHECKOUT_PAYMENT_STRICT = [
  'https://pkgs.rinne.com.br',
  'https://api.rinne.com.br',
  'https://api-sandbox.rinne.com.br',
  'https://t.rinne.com.br',
  'https://t-sandbox.rinne.com.br',
  'https://js.evervault.com',
  'https://*.evervault.com',
]
  .map(o => ` ${o}`)
  .join('');

// Bloqueios da CSP viram relatório no Sentry (só com DSN, ou seja, produção).
const CSP_REPORT_URL = cspReportUrl(process.env.NEXT_PUBLIC_SENTRY_DSN);

function contentSecurityPolicy(pay: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${SCRIPT_ORIGINS.join(' ')}` + pay,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://www.google.com https://widget.trustpilot.com https://firebasestorage.googleapis.com https://lh3.googleusercontent.com https://d1w2poirtb3as9.cloudfront.net https://www.googletagmanager.com https://*.tile.openstreetmap.org https://www.facebook.com https://csi.gstatic.com" +
      (process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' ? ' http://127.0.0.1:9199' : ''),
    // www.google.com também em connect-src (não só script-src): o próprio
    // script do reCAPTCHA faz uma chamada de rede pra /recaptcha/api2/clr,
    // sem isso ela quebrava silenciosamente por CSP (bug preexistente,
    // achado ao investigar por que o GA4 não carregava).
    // apis.google.com: o platform.js do selo do Google Avaliações do
    // Consumidor manda a própria telemetria para /js/gen_204.
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com https://apis.google.com https://oauth2.googleapis.com https://api.abacatepay.com https://viacep.com.br https://nominatim.openstreetmap.org https://www.thecolorapi.com https://tessdata.projectnaptha.com https://cdn.jsdelivr.net https://unpkg.com https://storage.googleapis.com https://*.ingest.us.sentry.io https://*.ingest.sentry.io https://www.google.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.facebook.com https://api.pwnedpasswords.com https://tiles.openfreemap.org https://tile.openstreetmap.org https://challenges.cloudflare.com https://cloudflareinsights.com" +
      EMULATOR_CONNECT_SRC +
      pay,
    'frame-src https://challenges.cloudflare.com https://widget.trustpilot.com https://www.google.com https://recaptcha.google.com https://accounts.google.com https://*.firebaseapp.com https://*.web.app' +
      pay,
    "worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    'upgrade-insecure-requests',
    // Todo script carregado passa pela política de Trusted Types do site
    // (src/components/TrustedTypesScript.tsx).
    "require-trusted-types-for 'script'",
    ...(CSP_REPORT_URL ? [`report-uri ${CSP_REPORT_URL}`, 'report-to csp'] : []),
  ].join('; ');
}

/**
 * Câmera só no painel: o leitor de etiquetas do estoque usa a câmera do
 * celular. Vale para todo o /painel porque a navegação dentro do painel não
 * recarrega a página, e a política que vale é a da primeira página aberta.
 */
function permissionsPolicy(pathname: string): string {
  const camera = pathname === '/painel' || pathname.startsWith('/painel/') ? 'camera=(self)' : 'camera=()';
  return `${camera}, microphone=(), geolocation=(), payment=(), usb=()`;
}

function applySecurityHeaders(res: NextResponse, pathname = ''): void {
  const checkout = isCheckoutPath(pathname);
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('X-DNS-Prefetch-Control', 'off');
  res.headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  res.headers.set('Permissions-Policy', permissionsPolicy(pathname));
  res.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.headers.set('Content-Security-Policy', contentSecurityPolicy(checkout ? CHECKOUT_PAYMENT_SRC : ''));
  if (checkout && CSP_REPORT_URL) {
    res.headers.set('Content-Security-Policy-Report-Only', contentSecurityPolicy(CHECKOUT_PAYMENT_STRICT));
  }
  if (CSP_REPORT_URL) res.headers.set('Reporting-Endpoints', `csp="${CSP_REPORT_URL}"`);
  res.headers.delete('Server');
  res.headers.delete('X-Powered-By');
}

// GET públicos e iguais para todo mundo, com Cache-Control próprio.
const PUBLIC_CACHED_API = new Set([
  '/api/maintenance/status',
  '/api/settings/public',
  '/api/products',
  '/api/checkout/pix-discount',
]);

// ── Middleware principal ──────────────────────────────────────────────────────

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Com a Cloudflare na frente (EDGE_SHARED_SECRET configurado), só aceita o
  // que passou por ela: quem chamasse o endereço do App Hosting direto
  // pularia o firewall, o anti-bot e o limite de DDoS da Cloudflare. Sem o
  // segredo configurado, nada muda.
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'mikma-lencois';
  if (process.env.EDGE_SHARED_SECRET && !cameThroughEdge(req.headers) && !(await isEdgeBypassActive(projectId))) {
    return new NextResponse('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  // Scanners de vulnerabilidade (procurando WordPress/PHP que não existe
  // aqui) batem constantemente em qualquer domínio público na internet,
  // 24h por dia, independente de tráfego real. Sem essa checagem, cada
  // uma dessas tentativas passava pelo fluxo completo de manutenção
  // (Firestore + geo lookup) só pra no fim dar 404 de qualquer forma.
  if (SCANNER_PATH_PATTERN.test(pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  const isExempt = maintenanceExemptPath(pathname);

  let maintenanceActive = false;
  if (!isExempt) {
    // Mesma regra do getClientIp (lib/platform/ip.ts): Cloudflare comprovada >
    // x-fah-client-ip do App Hosting > x-forwarded-for só no ambiente local.
    const ip = clientIpFromHeaders(req.headers);

    const active = await getMaintenanceStatus(projectId);
    maintenanceActive = active;

    if (active) {
      // ID do documento = HMAC do IP (ver lib/platform/maintenanceQueue.ts).
      const docId = await maintenanceDocId(ip, process.env.STAFF_SESSION_SECRET);
      // Staff logado (seller/admin) sempre vê o site normal, independente
      // de IP liberado, não faz sentido pedir pra quem está trabalhando
      // no painel também ficar liberando o próprio IP toda vez que a rede
      // muda (café, 4G, trabalho remoto etc.). Importante: NÃO retorna
      // direto aqui, só pula o bloqueio, pra continuar o fluxo normal
      // (headers de segurança, cache-control etc. aplicados mais abaixo).
      let staffBypass = false;
      const staffCookie = req.cookies.get(STAFF_SESSION_COOKIE)?.value;
      const staffSecret = process.env.STAFF_SESSION_SECRET;
      if (staffCookie && staffSecret) {
        const session = await verifyStaffSession(staffCookie, staffSecret);
        // Saiu da equipe depois de receber o cookie: não pula mais (lib/staff/staffSessionRevoked.ts).
        staffBypass =
          !!session && !(await (await import('@/lib/staff/staffSessionRevoked')).staffSessionRevoked(session));
      }

      if (!staffBypass) {
        const released = await isIpReleased(projectId, docId);

        if (!released) {
          // A fila não é mais preenchida aqui: cada requisição de qualquer
          // IP (inclusive robô com user-agent de navegador) virava uma
          // entrada. Quem entra na fila agora é o navegador que abre
          // /manutencao e fica nela (ver /api/maintenance/queue). O caminho
          // pedido vai junto, sem query string (links de e-mail têm token).
          // Robô de busca recebe 503 com Retry-After (o que o Google pede
          // para manutenção): sem isso ele seguia o redirecionamento e
          // tratava /manutencao como cópia da página pedida.
          if (SEARCH_BOT.test(req.headers.get('user-agent') ?? '')) {
            return new NextResponse('Em manutenção. Voltamos em breve.', {
              status: 503,
              headers: {
                'Retry-After': '3600',
                'Cache-Control': 'no-store',
                'Content-Type': 'text/plain; charset=utf-8',
              },
            });
          }
          const target = new URL('/manutencao', req.url);
          const wanted = pathOnly(pathname);
          if (wanted && wanted !== '/' && !wanted.startsWith('/manutencao')) target.searchParams.set('de', wanted);
          const redirectRes = NextResponse.redirect(target);
          redirectRes.headers.set('Cache-Control', 'no-store, must-revalidate');
          applySecurityHeaders(redirectRes, pathname);
          return redirectRes;
        }
      }
    }
  }

  const res = NextResponse.next();
  applySecurityHeaders(res, pathname);
  // A tela de manutenção nunca deve aparecer no Google.
  if (pathname.startsWith('/manutencao')) res.headers.set('X-Robots-Tag', 'noindex, follow');

  // Páginas do painel e auth: nunca cachear (dados do usuário)
  // Páginas da loja: deixar o Next.js/CDN cachearem normalmente via ISR
  // O middleware já garantiu que manutenção ativa redireciona antes de chegar aqui
  const privatePage =
    pathname.startsWith('/painel') ||
    pathname.startsWith('/contabilidade') ||
    pathname.startsWith('/conta') ||
    pathname.startsWith('/perfil') ||
    pathname.startsWith('/pedidos') ||
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/carrinho') ||
    pathname.startsWith('/entrar') ||
    pathname.startsWith('/cadastro') ||
    pathname.startsWith('/redefinir-senha') ||
    pathname.startsWith('/confirmar-email');
  if (
    privatePage ||
    // Rotas públicas definem o próprio cache (a CDN guarda a resposta); antes
    // o no-store daqui anulava o s-maxage delas e toda chamada ia ao servidor.
    (pathname.startsWith('/api/') && !PUBLIC_CACHED_API.has(pathname))
  ) {
    res.headers.set('Cache-Control', 'private, no-store');
  }
  // Páginas públicas da loja (/, /produtos, /sobre, etc.): o Next define o
  // Cache-Control (páginas estáticas) e a Cloudflare guarda o HTML.
  const edge = privatePage || isExempt ? null : edgeHtmlCache(req, maintenanceActive);
  if (edge) {
    res.headers.set('Cloudflare-CDN-Cache-Control', edge);
    // Etiqueta para limpar só o HTML depois de um deploy (scripts/cloudflare-purge-html.sh).
    res.headers.set('Cache-Tag', 'html');
  }

  return res;
}

export const config = {
  // Arquivos estáticos (imagens, robots, sitemap) não passam pelo proxy:
  // cada um custava uma execução e, sem cache, uma leitura do Firestore.
  // A extensão só pula o proxy na raiz e nas pastas de arquivos (public/
  // natal, pagamento; feed do Google; .well-known). Antes valia em qualquer
  // caminho: /painel/pedidos/x.png abria o painel sem CSP nem
  // X-Frame-Options (dava para pôr o painel num iframe de outro site) e
  // sem a checagem da Cloudflare e da manutenção.
  matcher: [
    '/((?!_next/static|_next/image|favicon|logo|public|icons|manifest|brand/|(?:natal/|pagamento/|feed/|\\.well-known/)?[^/]+\\.(?:jpg|jpeg|png|webp|avif|svg|ico|gif|txt|xml|webmanifest|woff2?)$).*)',
  ],
};
