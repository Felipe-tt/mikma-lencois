import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { panelSkeletonKind } from './panelSkeletonKind';

// O esqueleto da espera do login tem que ser o mesmo do loading.tsx da rota:
// senão a tela troca de desenho quando o login confirma.
const BY_COMPONENT: Record<string, ReturnType<typeof panelSkeletonKind>> = {
  HomeSkeleton: 'home',
  OrdersSkeleton: 'orders',
  OrderSkeleton: 'order',
  ReturnsSkeleton: 'returns',
  MessagesSkeleton: 'messages',
  PanelDashboardSkeleton: 'reports',
  PanelFormSkeleton: 'form',
  PanelSkeleton: 'list',
};

const ROOT = join(process.cwd(), 'src/app/painel');

function loadingFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return loadingFiles(path);
    return name === 'loading.tsx' ? [path] : [];
  });
}

describe('panelSkeletonKind', () => {
  const files = loadingFiles(ROOT);

  it('acha os loading.tsx do painel', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files.map(f => [relative(ROOT, f), f]))('%s usa o mesmo esqueleto', (_, file) => {
    const route = `/painel/${relative(ROOT, file).replace(/\/?loading\.tsx$/, '')}`
      .replace(/\/$/, '')
      .replace(/\[[^\]]+\]/g, 'abc123');
    const component = readFileSync(file, 'utf8').match(/return <(\w+)/)?.[1] ?? '';
    expect(BY_COMPONENT[component], component).toBeDefined();
    expect(panelSkeletonKind(route)).toBe(BY_COMPONENT[component]);
  });

  it('barra no fim e telas sem esqueleto próprio', () => {
    expect(panelSkeletonKind('/painel/')).toBe('home');
    expect(panelSkeletonKind('/painel/pedidos/')).toBe('orders');
    expect(panelSkeletonKind('/painel/pedidos/abc/etiqueta')).toBe('order');
    expect(panelSkeletonKind('/painel/seguranca')).toBe('list');
    expect(panelSkeletonKind('/painel/estoque/pecas')).toBe('list');
  });
});
