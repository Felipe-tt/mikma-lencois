import * as staticInfo from 'next/dist/build/analysis/get-page-static-info';
import { describe, expect, it } from 'vitest';

// Mesma conversão que o Next faz do matcher no build.
import { config } from '@/proxy';

type Matchers = (matcher: string[], nextConfig: object) => Array<{ regexp: string }>;
const { getMiddlewareMatchers } = staticInfo as unknown as { getMiddlewareMatchers: Matchers };
const regexps = getMiddlewareMatchers(config.matcher, {}).map(m => new RegExp(m.regexp));
const passesMatcher = (path: string) => regexps.some(r => r.test(path));

describe('matcher do proxy', () => {
  it('páginas com extensão no fim passam pelo proxy (CSP, X-Frame-Options, manutenção)', () => {
    for (const p of [
      '/painel/pedidos/abc.png',
      '/painel/produtos/x.txt',
      '/pedidos/abc.svg',
      '/produtos/lencol.jpg',
      '/montar/tok.xml',
      '/conta/x.ico',
    ]) {
      expect(passesMatcher(p), p).toBe(true);
    }
  });

  it('páginas comuns passam', () => {
    for (const p of ['/', '/produtos', '/painel', '/painel/pedidos/abc', '/api/orders/abc', '/feed/foto/abc/0']) {
      expect(passesMatcher(p), p).toBe(true);
    }
  });

  it('arquivos estáticos de verdade continuam fora', () => {
    for (const p of [
      '/logo.png',
      '/og-mikma.jpg',
      '/hero-mikma.jpg',
      '/favicon.ico',
      '/robots.txt',
      '/sitemap.xml',
      '/llms.txt',
      '/security.txt',
      '/.well-known/security.txt',
      '/natal/mikma-natal.jpg',
      '/pagamento/visa.svg',
      '/brand/logo-bimi.svg',
      '/feed/google.xml',
      '/_next/static/chunks/a.js',
      '/_next/image',
    ]) {
      expect(passesMatcher(p), p).toBe(false);
    }
  });
});
