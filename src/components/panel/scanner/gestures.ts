// Gestos na imagem da câmera do leitor (LabelScanner): pinça de dois dedos
// para o zoom e toque curto para focar.

interface Point {
  x: number;
  y: number;
}

/** Distância entre os dois dedos na tela. */
export function fingerDistance(fingers: Map<number, Point>): number {
  const [a, b] = [...fingers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Toque curto e parado (até 350 ms e 12 px), com nenhum outro dedo na tela. */
export function isTap(
  tq: { x: number; y: number; t: number } | null,
  fingersLeft: number,
  e: { timeStamp: number; clientX: number; clientY: number },
): boolean {
  return !(!tq || fingersLeft || e.timeStamp - tq.t > 350 || Math.hypot(e.clientX - tq.x, e.clientY - tq.y) > 12);
}
