type Kind = 'home' | 'orders' | 'order' | 'returns' | 'messages' | 'reports' | 'form' | 'list';

/**
 * Qual esqueleto cada tela do painel usa enquanto o login confere: o mesmo
 * do loading.tsx da rota, que é o mesmo que a tela mostra esperando os dados.
 */
export function panelSkeletonKind(pathname: string): Kind {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/painel') return 'home';
  if (path === '/painel/pedidos') return 'orders';
  if (path.startsWith('/painel/pedidos/')) return 'order';
  if (path === '/painel/trocas' || path.startsWith('/painel/trocas/')) return 'returns';
  if (path === '/painel/mensagens' || path.startsWith('/painel/mensagens/')) return 'messages';
  if (path === '/painel/relatorios' || path.startsWith('/painel/relatorios/')) return 'reports';
  if (path.startsWith('/painel/produtos/') || path === '/painel/configuracoes') return 'form';
  return 'list';
}
