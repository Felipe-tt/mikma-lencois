import QRCode from 'qrcode';

import { readableCode, qrContent, type Piece } from '@/lib/inventory/pieceCodes';

/**
 * Desenho da etiqueta 50 x 30 mm da peça, no tamanho exato da cabeça da
 * NIIMBOT B1 (203 dpi: 384 x 240 pontos), só em preto e branco (papel
 * térmico). QR grande à esquerda com módulos de 10 pontos (1,25 mm), para o
 * celular ler de longe e rápido; à direita a marca, o código para digitar se
 * a etiqueta riscar, o tamanho em destaque, o produto e o resto da variação.
 *
 * Só roda no painel, quando alguém gera ou reimprime etiquetas.
 */
const LABEL_W = 384;
const LABEL_H = 240;

type LabelPiece = Pick<Piece, 'codigo' | 'produto' | 'variacao'>;

const FONT = 'system-ui, Roboto, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "Roboto Mono", Menlo, monospace';

/** Quebra o texto em até `max` linhas que cabem em `largura`, com reticências no fim. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = '';
  let i = 0;
  for (; i < words.length; i++) {
    const attempt = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(attempt).width <= maxWidth || !current) {
      current = attempt;
      continue;
    }
    out.push(current);
    current = words[i];
    if (out.length === max) break;
  }
  if (out.length < max && current) {
    out.push(current);
    i = words.length;
  }
  if (i < words.length || ctx.measureText(out[out.length - 1] ?? '').width > maxWidth) {
    let last = out[out.length - 1] ?? '';
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
    out[out.length - 1] = `${last}…`;
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/**
 * QR com cantos arredondados: módulos com a ponta suave e os três olhos
 * desenhados como anéis. Continua um QR comum para qualquer leitor, só
 * mais bonito (o arredondado não passa de 30% do módulo).
 */
function drawQr(ctx: CanvasRenderingContext2D, text: string, x0: number, y0: number, moduleSize: number): number {
  // Maiúsculas: o QR fica no modo alfanumérico, versão 1 (21 x 21).
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const isEye = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!isEye(r, c) && qr.modules.get(r, c)) {
        roundRect(ctx, x0 + c * moduleSize, y0 + r * moduleSize, moduleSize, moduleSize, moduleSize * 0.3);
      }
    }
  }
  for (const [r, c] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ]) {
    const x = x0 + c * moduleSize;
    const y = y0 + r * moduleSize;
    ctx.fillStyle = '#000';
    roundRect(ctx, x, y, 7 * moduleSize, 7 * moduleSize, moduleSize * 1.8);
    ctx.fillStyle = '#fff';
    roundRect(ctx, x + moduleSize, y + moduleSize, 5 * moduleSize, 5 * moduleSize, moduleSize * 1.2);
    ctx.fillStyle = '#000';
    roundRect(ctx, x + 2 * moduleSize, y + 2 * moduleSize, 3 * moduleSize, 3 * moduleSize, moduleSize * 0.8);
  }
  return n * moduleSize;
}

export function drawLabel(canvas: HTMLCanvasElement, piece: LabelPiece): HTMLCanvasElement {
  canvas.width = LABEL_W;
  canvas.height = LABEL_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, LABEL_W, LABEL_H);

  const moduleSize = 10;
  const qrSide = drawQr(ctx, qrContent(piece.codigo), 14, Math.floor((LABEL_H - 21 * moduleSize) / 2), moduleSize);

  const tx = 14 + qrSide + 14;
  const maxWidth = LABEL_W - tx - 10;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';

  // Marca, espaçada, como num selo.
  ctx.font = `800 13px ${FONT}`;
  ctx.letterSpacing = '3px';
  ctx.fillText('MIKMA', tx, 16);
  ctx.letterSpacing = '0px';

  const [a, b] = readableCode(piece.codigo).split('-');
  ctx.font = `700 34px ${MONO}`;
  ctx.fillText(a, tx, 36);
  ctx.fillText(b, tx, 72);

  ctx.fillRect(tx, 114, maxWidth, 2);

  // "Casal · Malha · Branco": o tamanho vai num selo preto (é o que se
  // procura de longe na prateleira), o resto vai embaixo do nome.
  const [size, ...rest] = piece.variacao.split(' · ');
  let y = 124;
  if (size) {
    ctx.font = `800 15px ${FONT}`;
    const text = size.toUpperCase();
    const w = Math.min(maxWidth, ctx.measureText(text).width + 16);
    roundRect(ctx, tx, y, w, 24, 6);
    ctx.fillStyle = '#fff';
    ctx.fillText(wrapLines(ctx, text, w - 16, 1)[0], tx + 8, y + 5);
    ctx.fillStyle = '#000';
    y += 32;
  }

  ctx.font = `700 18px ${FONT}`;
  for (const l of wrapLines(ctx, piece.produto, maxWidth, 2)) {
    ctx.fillText(l, tx, y);
    y += 21;
  }
  if (rest.length) {
    ctx.font = `400 16px ${FONT}`;
    const fits = Math.max(1, Math.floor((LABEL_H - 8 - y) / 19));
    for (const l of wrapLines(ctx, rest.join(' · '), maxWidth, fits)) {
      ctx.fillText(l, tx, y + 2);
      y += 19;
    }
  }
  return canvas;
}
