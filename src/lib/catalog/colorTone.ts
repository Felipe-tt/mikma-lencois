/**
 * Cor do hex no espaço CIELAB (D65): L* é a claridade como o olho sente
 * (0 preto, 100 branco). Serve para o tom da busca ("lençol claro") e para
 * juntar no filtro de cor as cores que a pessoa não distingue.
 * Hex inválido devolve null.
 */
export function labOf(hex: string | undefined): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Diferença entre duas cores (ΔE 1976): abaixo de ~10, tecido lado a lado parece a mesma cor. */
export function colorDifference(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** "claro" (Branco, Areia, Bege), "escuro" (Grafite, Marinho) ou "" no meio e sem hex válido. */
export function toneOf(hex: string | undefined): '' | 'claro' | 'escuro' {
  const lab = labOf(hex);
  if (!lab) return '';
  if (lab[0] >= 78) return 'claro';
  if (lab[0] <= 45) return 'escuro';
  return '';
}
