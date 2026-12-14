import { Agenda, type Caixa, type Janela, paraVideo, pequeno } from './janelas';
import { criarRecorte, recorte2d, type Recorte } from './recorte';
import type { Achado, Ponto } from './detector';

/**
 * O leitor rápido, para o Chrome do Android (BarcodeDetector, que usa o ML
 * Kit do aparelho):
 *
 * - dois leitores trabalham juntos: enquanto um lê, o outro já pega a
 *   próxima janela, e o mesmo quadro pode ser lido em várias janelas
 *   (ver janelas.ts) antes do próximo chegar;
 * - cada janela sai da GPU já recortada e no tamanho certo (recorte.ts);
 * - etiqueta pequena vista uma vez ganha uma janela só dela até sair de
 *   vista, para não piscar nem perder a leitura;
 * - o leitor é aquecido antes da câmera abrir (o primeiro uso carrega o
 *   modelo, que leva uns 300 ms);
 * - se o aparelho não dá conta do 4K (passadas lentas demais), pede para a
 *   câmera baixar para Full HD.
 */
type Nativo = {
  detect(src: ImageBitmapSource): Promise<Array<{ rawValue: string; cornerPoints?: Ponto[]; boundingBox?: DOMRectReadOnly }>>
};
export type NativoCtor = {
  new (opts: { formats: string[] }): Nativo
  getSupportedFormats?: () => Promise<string[]>
};

/** Quantos leitores em paralelo. */
const LEITORES = 2;
/** Etiqueta pequena sem ser vista por esse tempo deixa de ser seguida. */
const SEGUIR_MS = 1200;
/** Passada mais lenta que isso, na média, com vídeo acima de Full HD: baixa a resolução. */
const LENTO_MS = 110;

function cantosDaCaixa(b: DOMRectReadOnly): Ponto[] {
  return [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }];
}

function caixa(c: Ponto[]): Caixa {
  const xs = c.map(p => p.x), ys = c.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export async function aquecer(Ctor: NativoCtor): Promise<Nativo[]> {
  const ds = Array.from({ length: LEITORES }, () => new Ctor({ formats: ['qr_code'] }));
  try {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(64, 64) : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const bmp = await createImageBitmap(c);
    await Promise.all(ds.map(d => d.detect(bmp).catch(() => [])));
    bmp.close();
  } catch { /* aquecer é só para ganhar tempo */ }
  return ds;
}

export type Estatistica = { passadas: number; porSegundo: number; mediaMs: number; janelas: Record<string, number> };

export function iniciarMotor(leitores: Nativo[], video: HTMLVideoElement, aoAchar: (a: Achado[]) => void, opts: { baixar?: () => void } = {}) {
  let parar = false;
  let recorte: Recorte = criarRecorte();
  let falhasRecorte = 0;
  const agenda = new Agenda();
  const seguidos = new Map<string, { caixa: Caixa; em: number }>();

  // Quadros: cada quadro novo da câmera ganha um número; a mesma janela não
  // é lida duas vezes no mesmo quadro.
  let quadro = 0;
  let feitas = new Set<string>();
  let acordar: Array<() => void> = [];
  const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback?.bind(video);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const novoQuadro = () => {
    if (parar) return;
    quadro++;
    feitas = new Set();
    const a = acordar;
    acordar = [];
    for (const f of a) f();
    if (rvfc) rvfc(novoQuadro); else timer = setTimeout(novoQuadro, 33);
  };
  novoQuadro();
  const esperarQuadro = () => new Promise<void>(r => acordar.push(r));

  const est: Estatistica = { passadas: 0, porSegundo: 0, mediaMs: 0, janelas: {} };
  let janelaT0 = performance.now(), janelaN = 0;
  let pedidoBaixar = false;

  function seguir(): Array<{ chave: string; caixa: Caixa }> {
    const agora = performance.now();
    const out: Array<{ chave: string; caixa: Caixa }> = [];
    for (const [chave, s] of seguidos) {
      if (agora - s.em > SEGUIR_MS) seguidos.delete(chave);
      else out.push({ chave, caixa: s.caixa });
    }
    return out;
  }

  async function passada(d: Nativo, j: Janela) {
    let bmp: ImageBitmap;
    try {
      bmp = await recorte.tirar(video, quadro, j);
      falhasRecorte = 0;
    } catch {
      if (++falhasRecorte >= 3) { recorte.fechar(); recorte = recorte2d(); }
      return;
    }
    const t0 = performance.now();
    let r: Awaited<ReturnType<Nativo['detect']>> = [];
    try { r = await d.detect(bmp); } catch { /* quadro ruim */ } finally { bmp.close(); }
    const ms = performance.now() - t0;
    if (parar) return;

    est.passadas++;
    est.mediaMs = est.mediaMs ? est.mediaMs * 0.9 + ms * 0.1 : ms;
    janelaN++;
    if (t0 - janelaT0 > 1000) { est.porSegundo = janelaN * 1000 / (t0 - janelaT0); janelaT0 = t0; janelaN = 0; }
    if (!pedidoBaixar && opts.baixar && est.passadas > 40 && est.mediaMs > LENTO_MS && Math.max(video.videoWidth, video.videoHeight) > 1920) {
      pedidoBaixar = true;
      opts.baixar();
    }

    const achados: Achado[] = [];
    for (const x of r) {
      const c = x.cornerPoints?.length === 4 ? x.cornerPoints : x.boundingBox ? cantosDaCaixa(x.boundingBox) : null;
      if (!c || !x.rawValue) continue;
      const cantos = c.map(p => paraVideo(j, p));
      achados.push({ texto: x.rawValue, cantos });
      const cx = caixa(cantos);
      if (pequeno(Math.max(cx.w, cx.h), video.videoWidth, video.videoHeight)) seguidos.set(x.rawValue, { caixa: cx, em: performance.now() });
      else seguidos.delete(x.rawValue);
    }
    if (achados.length) {
      const nome = j.id.startsWith('seguir:') ? 'seguir' : j.id.replace(/\d$/, '');
      est.janelas[nome] = (est.janelas[nome] ?? 0) + achados.length;
    }
    aoAchar(achados);
  }

  async function trabalhar(d: Nativo) {
    while (!parar) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (video.readyState < 2 || !vw || !vh) { await esperarQuadro(); continue; }
      const j = agenda.proxima(vw, vh, seguir());
      if (feitas.has(j.id)) await esperarQuadro();
      if (parar) return;
      feitas.add(j.id);
      await passada(d, j);
    }
  }
  for (const d of leitores) void trabalhar(d);

  return {
    estatistica: () => est,
    parar() {
      parar = true;
      clearTimeout(timer);
      for (const f of acordar) f();
      acordar = [];
      recorte.fechar();
    },
  };
}
