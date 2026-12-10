/// <reference lib="webworker" />
import jsQR from 'jsqr';

/**
 * Leitor de QR para navegadores sem o BarcodeDetector (iPhone, Firefox).
 * Roda fora da tela para a câmera não travar: recebe um quadro em tons de
 * RGBA e devolve o texto e os quatro cantos do código.
 */
type Pedido = { id: number; largura: number; altura: number; pixels: ArrayBuffer };

self.onmessage = (e: MessageEvent<Pedido>) => {
  const { id, largura, altura, pixels } = e.data;
  let achado = null;
  try {
    const r = jsQR(new Uint8ClampedArray(pixels), largura, altura, { inversionAttempts: 'dontInvert' });
    if (r?.data) {
      const l = r.location;
      achado = { texto: r.data, cantos: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner] };
    }
  } catch { /* quadro ruim: responde vazio */ }
  (self as unknown as Worker).postMessage({ id, achado });
};
