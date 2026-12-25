/** Escala e rótulos dos gráficos de vendas do Início. */

/** Topo "redondo" da escala, um pouco acima do maior valor (centavos). */
export function scaleTop(max: number): number {
  if (max <= 0) return 10_000;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(m => m * magnitude >= max) ?? 10;
  return step * magnitude;
}

/** "R$ 800", "R$ 1,5 mil", "R$ 12 mil": rótulo de eixo, sem centavos. */
export function shortReais(cents: number): string {
  const reais = cents / 100;
  if (reais < 1000) return `R$ ${Math.round(reais)}`;
  return `R$ ${(reais / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
}
