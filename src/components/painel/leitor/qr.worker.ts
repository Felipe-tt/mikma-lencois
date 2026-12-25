/// <reference lib="webworker" />
import jsQR from 'jsqr';

/**
 * Leitor de QR para navegadores sem o BarcodeDetector (iPhone, Firefox).
 * Roda fora da tela para a câmera não travar. Recebe de preferência o
 * quadro da câmera (VideoFrame, transferido sem cópia) e a janela a ler:
 * recorta, reduz e tira os pixels aqui mesmo, num OffscreenCanvas, e a
 * página não toca em pixel nenhum. Sem VideoFrame, vem um ImageBitmap já
 * recortado; sem OffscreenCanvas no worker, os pixels prontos (RGBA).
 * Devolve o texto e os quatro cantos do código, em pixels da janela.
 */
interface Recorte {
  x: number;
  y: number;
  w: number;
  h: number;
  ow: number;
  oh: number;
}
type Pedido =
  | { id: number; quadro: VideoFrame; j: Recorte }
  | { id: number; bitmap: ImageBitmap }
  | { id: number; largura: number; altura: number; pixels: ArrayBuffer };

let tela: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

function pixelsDo(img: CanvasImageSource, j: Recorte): ImageData | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  if (!tela) {
    tela = new OffscreenCanvas(j.ow, j.oh);
    ctx = tela.getContext('2d', { willReadFrequently: true });
  }
  if (!ctx) return null;
  if (tela.width !== j.ow) tela.width = j.ow;
  if (tela.height !== j.oh) tela.height = j.oh;
  ctx.drawImage(img, j.x, j.y, j.w, j.h, 0, 0, j.ow, j.oh);
  return ctx.getImageData(0, 0, j.ow, j.oh);
}

self.onmessage = (e: MessageEvent<Pedido>) => {
  const m = e.data;
  let achado = null;
  let semCanvas = false;
  try {
    let dados: Uint8ClampedArray | null = null,
      w = 0,
      h = 0;
    if ('quadro' in m) {
      let img: ImageData | null = null;
      try {
        img = pixelsDo(m.quadro, m.j);
      } catch {
        img = null;
      } finally {
        m.quadro.close();
      }
      w = m.j.ow;
      h = m.j.oh;
      if (img) dados = img.data;
      else semCanvas = true;
    } else if ('bitmap' in m) {
      const b = m.bitmap;
      let img: ImageData | null = null;
      try {
        img = pixelsDo(b, { x: 0, y: 0, w: b.width, h: b.height, ow: b.width, oh: b.height });
      } catch {
        img = null;
      } finally {
        b.close();
      }
      w = b.width;
      h = b.height;
      if (img) dados = img.data;
      else semCanvas = true;
    } else {
      dados = new Uint8ClampedArray(m.pixels);
      w = m.largura;
      h = m.altura;
    }
    const r = dados ? jsQR(dados, w, h, { inversionAttempts: 'dontInvert' }) : null;
    if (r?.data) {
      const l = r.location;
      achado = { texto: r.data, cantos: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner] };
    }
  } catch {
    /* quadro ruim: responde vazio */
  }
  (self as unknown as Worker).postMessage({ id: m.id, achado, semCanvas });
};
