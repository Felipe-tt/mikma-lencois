/** Escala e rótulos dos gráficos de vendas do Início. */

/** Topo "redondo" da escala, um pouco acima do maior valor (centavos). */
export function topoDaEscala(maior: number): number {
  if (maior <= 0) return 10_000;
  const ordem = 10 ** Math.floor(Math.log10(maior));
  const passo = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(m => m * ordem >= maior) ?? 10;
  return passo * ordem;
}

/** "R$ 800", "R$ 1,5 mil", "R$ 12 mil": rótulo de eixo, sem centavos. */
export function reaisCurto(centavos: number): string {
  const reais = centavos / 100;
  if (reais < 1000) return `R$ ${Math.round(reais)}`;
  return `R$ ${(reais / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
}
