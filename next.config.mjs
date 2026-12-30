import { fileURLToPath } from 'node:url';

import { withSentryConfig } from '@sentry/nextjs/config';

// Identifica este build no navegador e no servidor (ver /api/version e
// lib/platform/chunkErrorReload.ts): uma aba aberta antes de um deploy que quebra ao
// misturar código antigo e novo descobre que há versão nova e recarrega.
const BUILD_VERSION = process.env.K_REVISION || process.env.GITHUB_SHA || String(Date.now());

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { NEXT_PUBLIC_BUILD_VERSION: BUILD_VERSION, NEXT_PUBLIC_BUILD_YEAR: String(new Date().getFullYear()) },

  // React Compiler: memoiza componentes e hooks sozinho no build, então a
  // tela só refaz o que mudou (menos trabalho a cada toque no celular).
  // Componente que quebra as regras do React é pulado, não quebrado; o
  // ESLint (react-hooks) aponta quais são.
  reactCompiler: true,

  // Prerender parcial: cada página sai como HTML estático e o que depende
  // da URL chega no mesmo envio. Dados da loja ficam em funções 'use cache'
  // (lib/catalog/catalog, lib/settings/settings) que o painel limpa por tag ao salvar.
  cacheComponents: true,
  // O revalidateTag do painel vale nas duas instâncias do Cloud Run: o
  // cache continua em memória, só as tags limpas passam pelo Firestore
  // (ver src/lib/platform/cacheTagSync.mjs).
  cacheHandlers: { default: fileURLToPath(new URL('./src/lib/platform/cacheTagSync.mjs', import.meta.url)) },
  // Cada link baixa antes só a parte pronta da página. Um <Link prefetch>
  // baixa também a lista que depende da URL: é o que o botão "Ver produtos"
  // usa para a lista abrir no toque, sem esperar o servidor.
  partialPrefetching: true,

  // A checagem de tipos roda antes, no "npm run build", com o TypeScript 7
  // (compilador nativo, ~1s). A do Next usaria a API do TypeScript 6
  // (pacote "typescript", mantido para o ESLint), bem mais lenta.
  typescript: { ignoreBuildErrors: true },

  // Nota fiscal: a nfewizard-io lê schemas XSD e fontes do PDF do próprio
  // pacote em tempo de execução; empacotar quebraria esses caminhos.
  serverExternalPackages: ['@node-rs/argon2', 'firebase-admin', 'nfewizard-io', '@nfewizard/shared', 'pdfkit'],
  // A cópia enxuta do servidor (standalone, a que roda no App Hosting) só
  // leva o que o build vê num require. A nota lê do disco o que ele não vê:
  // o binário do libxmljs2 (require('bindings')), os 205 schemas XSD da
  // SEFAZ, as fontes do pdfkit e o logo da DANFE. Sem eles a emissão quebrava em
  // produção com "Could not locate the bindings file".
  outputFileTracingIncludes: {
    '/**': [
      './node_modules/libxmljs2/build/Release/*.node',
      './node_modules/nfewizard-io/**/*',
      './node_modules/@nfewizard/shared/**/*',
      './node_modules/pdfkit/js/data/**/*',
      // Fora de public/: se a cópia enxuta já tiver uma pasta public, o App
      // Hosting não copia a de verdade e as imagens do site somem.
      './src/lib/nfe/assets/*',
    ],
  },

  // Sentry só pra erros: corta do bundle os logs de debug e o rastreamento
  // de performance (2% das visitas, que ninguém olhava e passava pelo
  // túnel /monitoring). As opções de "treeshake" do Sentry lá embaixo só
  // valem pro webpack, e o build usa Turbopack.
  compiler: {
    define: { __SENTRY_DEBUG__: 'false', __SENTRY_TRACING__: 'false' },
  },

  images: {
    // O adaptador do App Hosting desliga a otimização (unoptimized: true) a
    // não ser que esteja dito false aqui: o site servia as fotos originais
    // (a foto da home em JPEG de 254 KB, fotos de produto de até 176 KB) em
    // vez do WebP no tamanho da tela. O Lighthouse via ~1 s a mais no LCP.
    unoptimized: false,
    // O disco do Cloud Run é memória (512 MB): o cache das versões geradas
    // fica em até 64 MB (o CDN guarda cada uma por 7 dias, abaixo), e uma
    // foto de origem acima de 10 MB é recusada.
    maximumDiskCacheSize: 64 * 1024 * 1024,
    maximumResponseBody: 10 * 1024 * 1024,
    // Só as fotos do bucket da loja: antes qualquer bucket do Firebase (e
    // qualquer imagem do Google) podia ser otimizada aqui, queimando CPU e
    // banda do servidor com imagens de terceiros.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/v0/b/mikma-lencois.firebasestorage.app/o/**',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/v0/b/mikma-lencois.appspot.com/o/**',
      },
    ],
    // Só WebP: AVIF custa 5-10x mais CPU pra codificar no Cloud Run (1 vCPU)
    // e o ganho de tamanho sobre WebP é pequeno nas fotos de produto.
    formats: ['image/webp'],
    // Tamanhos usados no app, evita gerar versões desnecessárias. 1344 é o
    // celular grande (448 px, tela 3x), para ele não baixar a de computador;
    // 1920 entrega a foto original inteira (até 1832 px), sem esticar a menor.
    deviceSizes: [375, 640, 828, 1080, 1280, 1344, 1920],
    imageSizes: [64, 128, 256, 384],
    // 40: fundo apagado do banner de Natal (opacity 20%), onde a qualidade
    // não aparece e cada KB pesa no LCP da home.
    qualities: [40, 75],
    // Cache de imagens otimizadas por 7 dias no CDN
    minimumCacheTTL: 604800,
  },

  // security.txt (RFC 9116) mora em /.well-known; a rota fica em app/security.txt.
  // Sem X-Powered-By: Next.js nas respostas (não diz a tecnologia a quem
  // procura falha conhecida).
  poweredByHeader: false,

  async rewrites() {
    return [{ source: '/.well-known/security.txt', destination: '/security.txt' }];
  },

  async headers() {
    return [
      {
        // Assets estáticos com hash: cache de 1 ano (imutáveis). Reaplicado
        // porque o App Hosting não herda o cache automático de 1 ano que um
        // Next.js "puro" aplicaria — sem isso, medimos só 1h de TTL real em
        // produção (visto no relatório do PageSpeed Insights).
        source: '/_next/static/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        // Logos e favicons: 7 dias
        source: '/(logo.*|favicon.*|apple-touch-icon.*|hero-bg.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000' }],
      },
      {
        // Vale também para o que o proxy não toca (fontes, favicon, robots,
        // sitemap, JS): o DAST (ZAP) apontava esses arquivos sem nosniff,
        // HSTS e Permissions-Policy. As páginas recebem o resto no proxy.ts.
        source: '/(.*)',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        ],
      },
      {
        // Leitor de etiquetas do estoque (câmera do celular), ver
        // permissionsPolicy no proxy.ts. Vem depois para valer sobre a regra geral.
        source: '/painel/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
        ],
      },
      {
        source: '/painel',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
        ],
      },
    ];
  },
};
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Sem org/project/authToken, o plugin simplesmente pula o upload de
  // sourcemaps (loga um aviso, não falha o build), então isso é seguro
  // de deixar ligado mesmo antes de criar a conta no Sentry.
  silent: true,
  widenClientFileUpload: true,
  // Ad-blockers (uBlock, Brave, etc.) bloqueiam por padrão qualquer
  // request pra *.sentry.io / *.ingest.*, então boa parte dos usuários
  // reais nunca conseguia mandar erro nenhum (era isso que aparecia
  // como "blocked by CORS policy" no console, não é CORS de verdade,
  // é a extensão matando a request antes de sair do navegador).
  // Com tunnelRoute, o SDK do navegador manda pra uma rota do nosso
  // próprio domínio (mikma.com.br/monitoring), que o servidor repassa
  // pro Sentry por trás, invisível pra bloqueadores de anúncio.
  tunnelRoute: '/monitoring',
  webpack: {
    treeshake: { removeDebugLogging: true },
    reactComponentAnnotation: { enabled: true },
  },
});
