import { degrauAbaixo, dormir, Orcamento, perfilDo, type Perfil } from './aparelho';
import { focosDoMapa, nitidez } from './atencao';
import type { Achado, Ponto } from './detector';
import { Agenda, type Caixa, type Janela, inteiroPara, paraVideo, pequeno } from './janelas';
import { criarRecorte, recorte2d, type Quadro, type Recorte } from './recorte';

/**
 * O leitor rápido, para o Chrome do Android (BarcodeDetector, que usa o ML
 * Kit do aparelho). Roda de preferência num worker (motor.worker.ts), longe
 * da tela; sem worker, roda na página mesmo.
 *
 * - vários leitores trabalham juntos: enquanto um lê, o outro já pega a
 *   próxima janela, e o mesmo quadro é lido em várias janelas (ver
 *   janelas.ts) antes do próximo chegar. Nenhuma janela é lida duas vezes
 *   no mesmo quadro: pula para a próxima em vez de esperar;
 * - quantos leitores em paralelo se acerta sozinho: começa com 1, prova 2 e
 *   só fica com 2 se ler bem mais por segundo naquele aparelho;
 * - etiquetas grandes à vista: a passada da imagem inteira encolhe (lê
 *   igual, mais rápido); etiqueta pequena vista ganha uma janela só dela;
 * - celular mexendo rápido: o quadro sai borrado, então só a passada
 *   barata roda até ele parar;
 * - cada janela sai da GPU já recortada e no tamanho certo (recorte.ts);
 * - a GPU também faz, oito vezes por segundo, um mapa de onde há cara de
 *   QR (atencao.ts): cada lugar ganha uma janela ampliada só dele, no lugar
 *   da busca às cegas pelos cantos. Se um lugar desses não lê, a câmera
 *   foca nele sozinha e, se nem assim ler, pede o zoom da câmera por uns
 *   segundos. O mesmo mapa diz quando o quadro borrou;
 * - o ritmo segue o aparelho (aparelho.ts): no máximo tantas passadas por
 *   segundo e uma parte do tempo, e a passada lenta espaça a próxima. Assim
 *   sobra núcleo e GPU para a câmera e a tela no celular fraco;
 * - se as passadas continuam lentas, pede para a câmera descer um degrau
 *   de resolução (e de novo, se for preciso).
 */
interface Nativo {
  detect(
    src: ImageBitmapSource,
  ): Promise<Array<{ rawValue: string; cornerPoints?: Ponto[]; boundingBox?: DOMRectReadOnly }>>;
}
export interface NativoCtor {
  new (opts: { formats: string[] }): Nativo;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Leitores criados (o motor usa 2 ou 3, ver acima). */
const LEITORES = 2;
/** Etiqueta pequena sem ser vista por esse tempo deixa de ser seguida. */
const SEGUIR_MS = 1200;
/** Tamanho das etiquetas vistas nesse tempo define a passada `inteiro`. */
const TAMANHO_MS = 2500;
/** Passada mais lenta que isso, na média: a câmera desce um degrau de resolução. */
const LENTO_MS = 110;
/** Quanto tempo cada prova de leitores em paralelo dura. */
const PROVA_MS = 2500;
/** Um foco que fica esse tempo sem ser lido pede para a câmera focar nele. */
const FOCO_TEIMOSO_MS = 700;
/** Intervalo mínimo entre dois pedidos de foco. */
const REFOCAR_MS = 2500;
/** Depois de focar, quanto mais o foco teimoso espera antes de pedir o zoom da câmera. */
const AMPLIAR_APOS_MS = 1000;
/** Intervalo mínimo entre dois pedidos de zoom. */
const REAMPLIAR_MS = 6000;
/** Cada etiqueta seguida ganha no máximo uma passada `seguir` a cada tanto (o resto vai para achar as novas). */
const SEGUIR_CADA_MS = 150;

/** De onde vêm os quadros: o <video> da página ou os VideoFrames mandados ao worker. */
export interface Fonte {
  atual(): Quadro | null;
  /** Resolve quando chega um quadro novo (ou quando a fonte para). */
  esperar(): Promise<void>;
  /** Segura o quadro enquanto ele é lido; devolve quem solta. */
  segurar(q: Quadro): () => void;
}

export interface Estatistica {
  passadas: number;
  porSegundo: number;
  mediaMs: number;
  leitores: number;
  video: string;
  inteiro: number;
  movendo: boolean;
  focos: number;
  nitidez: number;
  janelas: Record<string, number>;
}

function cantosDaCaixa(b: DOMRectReadOnly): Ponto[] {
  return [
    { x: b.left, y: b.top },
    { x: b.right, y: b.top },
    { x: b.right, y: b.bottom },
    { x: b.left, y: b.bottom },
  ];
}

function sobrepoe(a: Caixa, b: Caixa): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function caixa(c: Ponto[]): Caixa {
  const xs = c.map(p => p.x),
    ys = c.map(p => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Cria e aquece `n` leitores (o celular fraco fica com um só: cada um ocupa memória). */
export async function aquecer(Ctor: NativoCtor, n = LEITORES): Promise<Nativo[]> {
  const ds = Array.from({ length: Math.max(1, Math.min(n, LEITORES)) }, () => new Ctor({ formats: ['qr_code'] }));
  try {
    const c =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(64, 64)
        : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const bmp = await createImageBitmap(c);
    await Promise.all(ds.map(d => d.detect(bmp).catch(() => [])));
    bmp.close();
  } catch {
    /* aquecer é só para ganhar tempo */
  }
  return ds;
}

/** Quadros direto do <video>, contados pelo requestVideoFrameCallback. */
export function fonteVideo(video: HTMLVideoElement): Fonte & { parar(): void } {
  let n = 0;
  let parar = false;
  let acordar: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rvfc = (
    video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
  ).requestVideoFrameCallback?.bind(video);
  const novo = () => {
    if (parar) return;
    n++;
    const a = acordar;
    acordar = [];
    for (const f of a) f();
    if (rvfc) rvfc(novo);
    else timer = setTimeout(novo, 33);
  };
  novo();
  return {
    atual: () =>
      video.readyState >= 2 && video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight, n } : null,
    esperar: () =>
      new Promise<void>(r => {
        if (parar) r();
        else acordar.push(r);
      }),
    segurar: () => () => undefined,
    parar() {
      parar = true;
      clearTimeout(timer);
      for (const f of acordar) f();
      acordar = [];
    },
  };
}

export interface OpcoesMotor {
  baixar?: () => void;
  movendo?: () => boolean;
  /** Ponto (fração do vídeo, 0 a 1) onde a câmera deve focar. */
  aoFocar?: (p: { x: number; y: number }) => void;
  /** Ponto (fração do vídeo) de um QR pequeno que não lê nem focando: vale o zoom da câmera. */
  aoAmpliar?: (p: { x: number; y: number }) => void;
  /** Ritmo e limites do aparelho (aparelho.ts); sem ele, o do nível médio. */
  perfil?: Perfil;
}

export function iniciarMotor(todos: Nativo[], fonte: Fonte, aoAchar: (a: Achado[]) => void, opts: OpcoesMotor = {}) {
  const perfil = opts.perfil ?? perfilDo('medio');
  const leitores = todos.slice(0, Math.max(1, perfil.leitores));
  const MAPA_MS = perfil.mapaMs;
  const orcamento = new Orcamento(perfil.ocupacao, perfil.maxPorS);
  let parar = false;
  let pausado = false;
  let acordarPausa: Array<() => void> = [];
  let recorte: Recorte = criarRecorte();
  let falhasRecorte = 0;
  const agenda = new Agenda();
  const seguidos = new Map<string, { caixa: Caixa; em: number; passadaEm: number }>();
  /** Lados (pixels do vídeo) das etiquetas vistas por último, para a passada `inteiro`. */
  const lados: Array<{ lado: number; em: number }> = [];
  let feitasQuadro = -1;
  let feitas = new Set<string>();

  const est: Estatistica = {
    passadas: 0,
    porSegundo: 0,
    mediaMs: 0,
    leitores: 1,
    video: '',
    inteiro: 0,
    movendo: false,
    focos: 0,
    nitidez: 0,
    janelas: {},
  };

  // Mapa de atenção (GPU): focos onde há cara de QR ainda não lido, e a
  // nitidez do quadro (borrado de repente = celular mexendo).
  let mapaEm = 0;
  let focos: Caixa[] = [];
  let focosAntes: Caixa[] = [];
  let nitMedia = 0;
  let borrado = false;
  const lidosRecentes: Array<{ caixa: Caixa; em: number }> = [];
  let teimoso: { cx: number; cy: number; desde: number } | null = null;
  let focouEm = 0;
  let ampliouEm = 0;
  function atualizarMapa(q: Quadro, agora: number) {
    if (agora - mapaEm < MAPA_MS) return;
    mapaEm = agora;
    let dados: Uint8Array | null = null;
    try {
      dados = recorte.mapa(q);
    } catch {
      dados = null;
    }
    if (!dados) {
      focos = [];
      focosAntes = [];
      return;
    }
    while (lidosRecentes.length && agora - lidosRecentes[0].em > 600) lidosRecentes.shift();
    const achadosMapa = focosDoMapa(
      dados,
      q.w,
      q.h,
      lidosRecentes.map(l => l.caixa),
    );
    // Só vale foco visto em dois mapas seguidos no mesmo lugar: textura
    // (teclado, tecido) pisca de um mapa para o outro, etiqueta fica.
    const novos = achadosMapa.map(f => f.caixa);
    focos = novos.filter(f => focosAntes.some(a => sobrepoe(a, f)));
    focosAntes = novos;
    est.focos = focos.length;
    const n = nitidez(dados);
    if (n !== null) {
      borrado = nitMedia > 0 && n < nitMedia * 0.55;
      if (!borrado) nitMedia = nitMedia ? nitMedia * 0.9 + n * 0.1 : n;
      est.nitidez = n;
    }
    // Foco teimoso (cara de QR que não lê): a câmera foca ali, sozinha.
    const f = focos[0];
    if (!f || (!opts.aoFocar && !opts.aoAmpliar)) {
      teimoso = null;
      return;
    }
    const cx = f.x + f.w / 2,
      cy = f.y + f.h / 2;
    const perto =
      teimoso &&
      Math.abs(teimoso.cx - cx) < Math.max(f.w, q.w / 40) * 1.5 &&
      Math.abs(teimoso.cy - cy) < Math.max(f.h, q.h / 40) * 1.5;
    if (!perto) {
      teimoso = { cx, cy, desde: agora };
      return;
    }
    teimoso!.cx = cx;
    teimoso!.cy = cy;
    const idade = agora - teimoso!.desde;
    if (opts.aoFocar && idade > FOCO_TEIMOSO_MS && agora - focouEm > REFOCAR_MS) {
      focouEm = agora;
      opts.aoFocar({ x: cx / q.w, y: cy / q.h });
    }
    // Focou e nem assim leu: QR pequeno perto do meio pede o zoom da câmera
    // (pixels de verdade, não ampliação), por uns segundos.
    const nx = cx / q.w,
      ny = cy / q.h;
    if (
      opts.aoAmpliar &&
      idade > FOCO_TEIMOSO_MS + AMPLIAR_APOS_MS &&
      agora - ampliouEm > REAMPLIAR_MS &&
      Math.max(f.w, f.h) < q.w * 0.05 &&
      Math.abs(nx - 0.5) < 0.22 &&
      Math.abs(ny - 0.5) < 0.22
    ) {
      ampliouEm = agora;
      opts.aoAmpliar({ x: nx, y: ny });
    }
  }
  let janelaT0 = performance.now(),
    janelaN = 0;
  /** Largura do vídeo quando pediu para baixar: só pede de novo depois que a câmera trocou. */
  let baixouDe = 0;
  let passadasDesdeBaixar = 0;

  // Prova de leitores em paralelo: 1 por PROVA_MS, depois 2. Em muito
  // celular o ML Kit lê um por vez, e o segundo só disputa GPU com a tela.
  let ativos = 1;
  let prova: { fase: 0 | 1 | 2; t0: number; n: number; taxa2: number } = { fase: 0, t0: 0, n: 0, taxa2: 0 };
  let acordarSlots: Array<() => void> = [];
  function mudarAtivos(n: number) {
    ativos = n;
    est.leitores = n;
    const a = acordarSlots;
    acordarSlots = [];
    for (const f of a) f();
  }
  function contarProva(agora: number) {
    if (prova.fase === 2 || leitores.length < 2) return;
    if (!prova.t0) {
      prova.t0 = agora;
      prova.n = 0;
      return;
    }
    prova.n++;
    if (agora - prova.t0 < PROVA_MS) return;
    const taxa = (prova.n * 1000) / (agora - prova.t0);
    if (prova.fase === 0) {
      prova = { fase: 1, t0: agora, n: 0, taxa2: taxa };
      mudarAtivos(2);
    } else {
      prova.fase = 2;
      if (taxa < prova.taxa2 * 1.25) mudarAtivos(1);
    }
  }

  function seguir(agora: number): Array<{ chave: string; caixa: Caixa }> {
    const out: Array<{ chave: string; caixa: Caixa }> = [];
    for (const [chave, s] of seguidos) {
      if (agora - s.em > SEGUIR_MS) seguidos.delete(chave);
      else if (agora - s.passadaEm >= SEGUIR_CADA_MS) out.push({ chave, caixa: s.caixa });
    }
    return out;
  }

  function menorLado(agora: number): number | null {
    while (lados.length && agora - lados[0].em > TAMANHO_MS) lados.shift();
    if (!lados.length) return null;
    let m = Infinity;
    for (const l of lados) m = Math.min(m, l.lado);
    return m;
  }

  /** A próxima janela ainda não lida neste quadro (ou null: todas já foram, espera o próximo). */
  function escolher(q: Quadro): Janela | null {
    if (feitasQuadro !== q.n) {
      feitasQuadro = q.n;
      feitas = new Set();
    }
    const agora = performance.now();
    atualizarMapa(q, agora);
    const movendo = (opts.movendo?.() ?? false) || borrado;
    const inteiroMax = inteiroPara(menorLado(agora), q.w, q.h);
    est.movendo = movendo;
    est.inteiro = inteiroMax;
    est.video = `${q.w}x${q.h}`;
    const seg = seguir(agora);
    for (let i = 0; i < 6; i++) {
      const j = agenda.proxima(q.w, q.h, seg, { movendo, inteiroMax, focos });
      if (!feitas.has(j.id)) {
        feitas.add(j.id);
        if (j.id.startsWith('seguir:')) {
          const sg = seguidos.get(j.id.slice(7));
          if (sg) sg.passadaEm = agora;
        }
        return j;
      }
    }
    return null;
  }

  /** Devolve quanto a passada levou (recorte + leitura), em ms. */
  async function passada(d: Nativo, q: Quadro, j: Janela): Promise<number> {
    let bmp: ImageBitmap;
    const inicio = performance.now();
    const soltar = fonte.segurar(q);
    try {
      bmp = await recorte.tirar(q, j);
      falhasRecorte = 0;
    } catch {
      if (++falhasRecorte >= 3) {
        recorte.fechar();
        recorte = recorte2d();
      }
      return performance.now() - inicio;
    } finally {
      soltar();
    }
    const t0 = performance.now();
    let r: Awaited<ReturnType<Nativo['detect']>> = [];
    try {
      r = await d.detect(bmp);
    } catch {
      /* quadro ruim */
    } finally {
      bmp.close();
    }
    const agora = performance.now();
    const ms = agora - t0;
    const total = agora - inicio;
    if (parar) return total;

    est.passadas++;
    est.mediaMs = est.mediaMs ? est.mediaMs * 0.9 + ms * 0.1 : ms;
    janelaN++;
    if (agora - janelaT0 > 1000) {
      est.porSegundo = (janelaN * 1000) / (agora - janelaT0);
      janelaT0 = agora;
      janelaN = 0;
    }
    contarProva(agora);
    orcamento.registrar(total);
    passadasDesdeBaixar++;
    if (
      opts.baixar &&
      passadasDesdeBaixar > 40 &&
      orcamento.mediaMs > LENTO_MS &&
      q.w !== baixouDe &&
      degrauAbaixo(q.w, q.h)
    ) {
      baixouDe = q.w;
      passadasDesdeBaixar = 0;
      opts.baixar();
    }

    const achados: Achado[] = [];
    for (const x of r) {
      const c = x.cornerPoints?.length === 4 ? x.cornerPoints : x.boundingBox ? cantosDaCaixa(x.boundingBox) : null;
      if (!c || !x.rawValue) continue;
      const cantos = c.map(p => paraVideo(j, p));
      achados.push({ texto: x.rawValue, cantos });
      const cx = caixa(cantos);
      const lado = Math.max(cx.w, cx.h);
      lados.push({ lado, em: agora });
      lidosRecentes.push({ caixa: cx, em: agora });
      if (lidosRecentes.length > 64) lidosRecentes.shift();
      if (lados.length > 64) lados.shift();
      if (pequeno(lado, q.w, q.h)) {
        seguidos.set(x.rawValue, { caixa: cx, em: agora, passadaEm: seguidos.get(x.rawValue)?.passadaEm ?? 0 });
      } else seguidos.delete(x.rawValue);
    }
    if (achados.length) {
      const nome = j.id.startsWith('seguir:') ? 'seguir' : j.id.replace(/\d(\+?)$/, '$1');
      est.janelas[nome] = (est.janelas[nome] ?? 0) + achados.length;
    }
    aoAchar(achados);
    return total;
  }

  async function trabalhar(d: Nativo, i: number) {
    while (!parar) {
      if (pausado) {
        await new Promise<void>(r => acordarPausa.push(r));
        continue;
      }
      if (i >= ativos) {
        await new Promise<void>(r => acordarSlots.push(r));
        continue;
      }
      const q = fonte.atual();
      const j = q && escolher(q);
      if (!q || !j) {
        await fonte.esperar();
        continue;
      }
      const ms = await passada(d, q, j);
      // Um quadro por vez e com folga: a câmera e a tela ficam com o resto.
      const espera = orcamento.espera(ms, ativos);
      if (espera > 0 && !parar) await dormir(espera);
    }
  }
  leitores.forEach((d, i) => void trabalhar(d, i));

  return {
    estatistica: () => est,
    /** Para de ler sem fechar nada (aba escondida, página salvando); `false` volta. */
    pausar(p: boolean) {
      pausado = p;
      if (p) return;
      const a = acordarPausa;
      acordarPausa = [];
      for (const f of a) f();
    },
    parar() {
      parar = true;
      mudarAtivos(0);
      this.pausar(false);
      recorte.fechar();
    },
  };
}
