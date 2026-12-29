import { planejar } from './planejar';

/** Letras do nome: medida, desenho da máscara e os pontos já planejados. */
export interface Bordado {
  /** Pontos em px de tela, com origem na linha de base (ver POR_PONTO em pontos.ts). */
  pontos: Float32Array;
  caixa: { x: number; y: number; w: number; h: number };
}

/** A serifa itálica do site: o nome da família vem do next/font, pela variável do CSS. */
export function criarFonte(pagina: Element) {
  const familia = getComputedStyle(pagina).getPropertyValue('--font-dm-serif').trim() || '"DM Serif Display"';
  return (tamanho: number) => `italic 400 ${tamanho}px ${familia}, Georgia, serif`;
}
export type Fonte = ReturnType<typeof criarFonte>;

/** Letra maior, linha mais grossa. */
export const linhaDe = (tamanho: number) => Math.max(1.3, Math.min(2.2, tamanho / 72));

/** Só a opacidade de cada pixel: é o que o planejamento usa. */
export function opacidade(x: CanvasRenderingContext2D, w: number, h: number) {
  const px = x.getImageData(0, 0, w, h).data;
  const alfa = new Uint8Array(w * h);
  for (let i = 0; i < alfa.length; i++) alfa[i] = px[i * 4 + 3];
  return alfa;
}

async function bordar(letra: string, tamanho: number, fonte: Fonte): Promise<Bordado> {
  const linha = linhaDe(tamanho);
  const escala = Math.min(1.6, 170 / tamanho);
  const S = tamanho * escala;
  const folga = Math.ceil(S * 0.12) + 4;
  const tela = document.createElement('canvas');
  const x = tela.getContext('2d', { willReadFrequently: true });
  if (!x) return { pontos: new Float32Array(0), caixa: { x: 0, y: 0, w: 1, h: 1 } };
  x.font = fonte(S);
  const m = x.measureText(letra);
  const esq = Math.ceil(m.actualBoundingBoxLeft) + folga;
  const cima = Math.ceil(m.actualBoundingBoxAscent) + folga;
  const w = Math.max(4, esq + Math.ceil(m.actualBoundingBoxRight) + folga);
  const h = Math.max(4, cima + Math.ceil(m.actualBoundingBoxDescent) + folga);
  tela.width = w;
  tela.height = h;
  x.font = fonte(S);
  x.lineJoin = 'round';
  // Fio fino demais não segura ponto: as hastes finas engordam um pouco.
  x.lineWidth = linha * escala * 1.25;
  x.strokeText(letra, esq, cima);
  x.fillText(letra, esq, cima);
  const pontos = await planejar({
    alfa: opacidade(x, w, h),
    w,
    h,
    escala,
    linha,
    raio: Math.max(2, Math.round(S * 0.045)),
    semente: (letra.codePointAt(0) ?? 1) * 7919 + 11,
  });
  for (let i = 0; i < pontos.length; i += 5) {
    pontos[i] = (pontos[i] - esq) / escala;
    pontos[i + 1] = (pontos[i + 1] - cima) / escala;
    pontos[i + 2] = (pontos[i + 2] - esq) / escala;
    pontos[i + 3] = (pontos[i + 3] - cima) / escala;
  }
  return { pontos, caixa: { x: -esq / escala, y: -cima / escala, w: w / escala, h: h / escala } };
}

const guardadas = new Map<string, Promise<Bordado>>();

/** A letra em pontos. Repetida (ou apagada e escrita de novo), sai da gaveta. */
export function letraBordada(letra: string, tamanho: number, fonte: Fonte) {
  const chave = `${letra}|${tamanho}`;
  let v = guardadas.get(chave);
  if (!v) {
    if (guardadas.size > 60) guardadas.clear();
    v = bordar(letra, tamanho, fonte);
    guardadas.set(chave, v);
  }
  return v;
}
