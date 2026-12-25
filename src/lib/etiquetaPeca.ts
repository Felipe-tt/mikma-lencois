import QRCode from 'qrcode';

import { codigoLegivel, conteudoQr, type Peca } from '@/lib/pecas';

/**
 * Desenho da etiqueta 50 x 30 mm da peça, no tamanho exato da cabeça da
 * NIIMBOT B1 (203 dpi: 384 x 240 pontos), só em preto e branco (papel
 * térmico). QR grande à esquerda com módulos de 10 pontos (1,25 mm), para o
 * celular ler de longe e rápido; à direita a marca, o código para digitar se
 * a etiqueta riscar, o tamanho em destaque, o produto e o resto da variação.
 *
 * Só roda no painel, quando alguém gera ou reimprime etiquetas.
 */
export const ETIQUETA_W = 384;
export const ETIQUETA_H = 240;

type PecaEtiqueta = Pick<Peca, 'codigo' | 'produto' | 'variacao'>;

const FONTE = 'system-ui, Roboto, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "Roboto Mono", Menlo, monospace';

/** Quebra o texto em até `max` linhas que cabem em `largura`, com reticências no fim. */
function linhas(ctx: CanvasRenderingContext2D, texto: string, largura: number, max: number): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let atual = '';
  let i = 0;
  for (; i < palavras.length; i++) {
    const tentativa = atual ? `${atual} ${palavras[i]}` : palavras[i];
    if (ctx.measureText(tentativa).width <= largura || !atual) {
      atual = tentativa;
      continue;
    }
    out.push(atual);
    atual = palavras[i];
    if (out.length === max) break;
  }
  if (out.length < max && atual) {
    out.push(atual);
    i = palavras.length;
  }
  if (i < palavras.length || ctx.measureText(out[out.length - 1] ?? '').width > largura) {
    let ultima = out[out.length - 1] ?? '';
    while (ultima && ctx.measureText(`${ultima}…`).width > largura) ultima = ultima.slice(0, -1).trimEnd();
    out[out.length - 1] = `${ultima}…`;
  }
  return out;
}

function retangulo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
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
function desenharQr(ctx: CanvasRenderingContext2D, texto: string, x0: number, y0: number, modulo: number): number {
  // Maiúsculas: o QR fica no modo alfanumérico, versão 1 (21 x 21).
  const qr = QRCode.create(texto, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const olho = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!olho(r, c) && qr.modules.get(r, c)) {
        retangulo(ctx, x0 + c * modulo, y0 + r * modulo, modulo, modulo, modulo * 0.3);
      }
    }
  }
  for (const [r, c] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ]) {
    const x = x0 + c * modulo;
    const y = y0 + r * modulo;
    ctx.fillStyle = '#000';
    retangulo(ctx, x, y, 7 * modulo, 7 * modulo, modulo * 1.8);
    ctx.fillStyle = '#fff';
    retangulo(ctx, x + modulo, y + modulo, 5 * modulo, 5 * modulo, modulo * 1.2);
    ctx.fillStyle = '#000';
    retangulo(ctx, x + 2 * modulo, y + 2 * modulo, 3 * modulo, 3 * modulo, modulo * 0.8);
  }
  return n * modulo;
}

export function desenharEtiqueta(canvas: HTMLCanvasElement, peca: PecaEtiqueta): HTMLCanvasElement {
  canvas.width = ETIQUETA_W;
  canvas.height = ETIQUETA_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ETIQUETA_W, ETIQUETA_H);

  const modulo = 10;
  const lado = desenharQr(ctx, conteudoQr(peca.codigo), 14, Math.floor((ETIQUETA_H - 21 * modulo) / 2), modulo);

  const tx = 14 + lado + 14;
  const largura = ETIQUETA_W - tx - 10;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';

  // Marca, espaçada, como num selo.
  ctx.font = `800 13px ${FONTE}`;
  ctx.letterSpacing = '3px';
  ctx.fillText('MIKMA', tx, 16);
  ctx.letterSpacing = '0px';

  const [a, b] = codigoLegivel(peca.codigo).split('-');
  ctx.font = `700 34px ${MONO}`;
  ctx.fillText(a, tx, 36);
  ctx.fillText(b, tx, 72);

  ctx.fillRect(tx, 114, largura, 2);

  // "Casal · Malha · Branco": o tamanho vai num selo preto (é o que se
  // procura de longe na prateleira), o resto vai embaixo do nome.
  const [tamanho, ...resto] = peca.variacao.split(' · ');
  let y = 124;
  if (tamanho) {
    ctx.font = `800 15px ${FONTE}`;
    const texto = tamanho.toUpperCase();
    const w = Math.min(largura, ctx.measureText(texto).width + 16);
    retangulo(ctx, tx, y, w, 24, 6);
    ctx.fillStyle = '#fff';
    ctx.fillText(linhas(ctx, texto, w - 16, 1)[0], tx + 8, y + 5);
    ctx.fillStyle = '#000';
    y += 32;
  }

  ctx.font = `700 18px ${FONTE}`;
  for (const l of linhas(ctx, peca.produto, largura, 2)) {
    ctx.fillText(l, tx, y);
    y += 21;
  }
  if (resto.length) {
    ctx.font = `400 16px ${FONTE}`;
    const cabem = Math.max(1, Math.floor((ETIQUETA_H - 8 - y) / 19));
    for (const l of linhas(ctx, resto.join(' · '), largura, cabem)) {
      ctx.fillText(l, tx, y + 2);
      y += 19;
    }
  }
  return canvas;
}
