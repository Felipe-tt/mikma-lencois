import type { Janela, Luz } from './luz';
import type { Medidas } from './medidas';
import type { Relevo } from './relevo';
import { BORRAO, CHAO, FOLHA, PLANO, TELA, V_FOLHA } from './tecido';
import { NUMEROS, type Folha } from './virada';

/** As texturas, cada uma sempre na mesma unidade: relevo (2), etiqueta, sombra (2) e o texto impresso. */
const TEXTURAS = ['T1', 'T2', 'TE', 'TS', 'TB', 'TX', 'TF'] as const;
type Textura = (typeof TEXTURAS)[number];
const ATRIBUTOS = { a: 0, P: 0, X: 1, Y: 2, Q: 3 };
/** De quão alto se olha a folha no ar, em alturas de tela. */
const OLHAR = 2.1;

/**
 * WebGL desenhado pelo processador (computador sem placa, máquina virtual):
 * cada quadro travaria a página, e o quadro parado do CSS já basta.
 */
function semPlaca(gl: WebGLRenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const nome = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(nome);
}

/** Tudo o que fala com a placa de vídeo. Devolve null onde não há uma. */
export function criarPlaca(tela: HTMLCanvasElement) {
  const contexto = tela.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!contexto || semPlaca(contexto)) return null;
  const gl = contexto;

  function programa(vs: string, fs: string) {
    const p = gl.createProgram();
    for (const [tipo, fonte] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(tipo)!;
      gl.shaderSource(s, fonte);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    for (const [nome, i] of Object.entries(ATRIBUTOS)) gl.bindAttribLocation(p, i, nome);
    gl.linkProgram(p);
    const lugares = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      /** Um número ou uma lista de 2 a 4. */
      por(nome: string, v: number | readonly number[]) {
        if (!lugares.has(nome)) lugares.set(nome, gl.getUniformLocation(p, nome));
        const u = lugares.get(nome) ?? null;
        if (typeof v === 'number') gl.uniform1f(u, v);
        else if (v.length === 2) gl.uniform2fv(u, v);
        else if (v.length === 3) gl.uniform3fv(u, v);
        else gl.uniform4fv(u, v);
      },
    };
  }
  type Programa = ReturnType<typeof programa>;
  // Todos começam a compilar já; só quem é usado espera ficar pronto.
  const plano = programa(TELA, PLANO);
  const folha = programa(V_FOLHA, FOLHA);
  const chao = programa(TELA, CHAO);
  const borrao = programa(TELA, BORRAO);
  if (!gl.getProgramParameter(plano.p, gl.LINK_STATUS)) return null;

  const texturas = Object.fromEntries(
    [...TEXTURAS, 'meio' as const].map(nome => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ]) {
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return [nome, t];
    }),
  ) as Record<Textura | 'meio', WebGLTexture>;
  const segurar = (nome: Textura) => {
    gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf(nome));
    gl.bindTexture(gl.TEXTURE_2D, texturas[nome]);
  };
  TEXTURAS.forEach(segurar);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  const tudo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tudo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pontos = gl.createBuffer();
  const cantos = gl.createBuffer();
  const quadro = gl.createFramebuffer();
  const fundura = gl.createRenderbuffer();
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let comum: Record<string, number | readonly number[]> = {};
  /** Largura e altura do mapa de sombra (um quarto da página). */
  let [sw, sh] = [1, 1];
  let K = 1;
  let nCantos = 0;

  function usar(p: Programa) {
    gl.useProgram(p.p);
    for (const [nome, v] of Object.entries(comum)) p.por(nome, v);
    TEXTURAS.forEach((nome, i) => gl.uniform1i(gl.getUniformLocation(p.p, nome), i));
    return p;
  }
  function telaInteira() {
    gl.bindBuffer(gl.ARRAY_BUFFER, tudo);
    for (const i of [1, 2, 3]) gl.disableVertexAttribArray(i);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function malhaDaFolha() {
    gl.bindBuffer(gl.ARRAY_BUFFER, pontos);
    [3, 3, 3, 2].forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, NUMEROS * 4, i * 12);
    });
    gl.drawElements(gl.TRIANGLES, nCantos, gl.UNSIGNED_SHORT, 0);
  }
  const naTela = () => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, tela.width, tela.height);
  };
  const pintarEm = (nome: 'TS' | 'TB' | 'meio') => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadro);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texturas[nome], 0);
    gl.viewport(0, 0, sw, sh);
  };

  return {
    /** Tamanho da tela em pontos por px da página. */
    vestir(m: Medidas, r: Relevo, luz: Luz, densidade: number) {
      tela.width = Math.round(m.W * densidade);
      tela.height = Math.round(m.H * densidade);
      K = tela.width / m.W;
      const e = m.etiqueta;
      comum = {
        M: [m.W, m.H],
        G: [r.gx, r.gy],
        C: r.casa,
        K,
        VH: m.V,
        NT: luz.escuro ? 1 : 0,
        JN: luz.forca,
        AB: luz.abajur ? 1 : 0,
        L: luz.dir,
        LC: luz.chave,
        AC: luz.ambiente,
        GA: m.largo ? 1.25 : 0.82,
        VT: 0,
        RE: [e.x, e.y, e.w, e.h],
      };
      [sw, sh] = [Math.ceil(m.W / 4), Math.ceil(m.H / 4)];
      for (const nome of ['TS', 'TB', 'meio'] as const) {
        // A de meio não tem unidade própria: passa pela da sombra larga.
        gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf(nome === 'TS' ? 'TS' : 'TB'));
        gl.bindTexture(gl.TEXTURE_2D, texturas[nome]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      segurar('TB');
      gl.bindRenderbuffer(gl.RENDERBUFFER, fundura);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, sw, sh);
    },
    imagem(nome: 'TE' | 'TX' | 'TF', c: TexImageSource) {
      segurar(nome);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    },
    marca(etiqueta: boolean) {
      comum.ET = etiqueta ? 1 : 0;
    },
    /** A hora do vento, em segundos. */
    vento(t: number) {
      comum.VT = t;
    },
    relevo({ gx, gy, inclinacao, extra }: Relevo) {
      // Números, não cor: sem multiplicar pelo alfa.
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (const [nome, dados] of [
        ['T1', inclinacao],
        ['T2', extra],
      ] as const) {
        segurar(nome);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gx, gy, 0, gl.RGBA, gl.UNSIGNED_BYTE, dados);
      }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    },
    lencol(janela: Janela, luz?: readonly number[]) {
      naTela();
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      const p = usar(plano);
      p.por('JG', janela);
      if (luz) p.por('L', luz);
      telaInteira();
    },
    /** A folha no ar, com o resto transparente: embaixo dela a página continua viva. */
    folha(f: Folha, janela: Janela, olho: readonly [number, number]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, pontos);
      gl.bufferData(gl.ARRAY_BUFFER, f.pontos, gl.DYNAMIC_DRAW);
      if (nCantos !== f.cantos.length) {
        nCantos = f.cantos.length;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cantos);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, f.cantos, gl.STATIC_DRAW);
      }
      const p = usar(folha);
      p.por('JG', janela);
      p.por('OL', [...olho, (comum.VH as number) * OLHAR]);
      p.por('CT', f.canto);
      p.por('D', f.direcao);
      // 1. A sombra, vista da luz.
      gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf('TS'));
      gl.bindTexture(gl.TEXTURE_2D, null);
      pintarEm('TS');
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fundura);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      p.por('LZ', 1);
      malhaDaFolha();
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      // 2. A mesma sombra, macia.
      const passo = (comum.VH as number) / 844;
      const b = usar(borrao);
      gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf('TS'));
      gl.bindTexture(gl.TEXTURE_2D, texturas.TS);
      pintarEm('meio');
      b.por('PX', [(2.1 * passo) / sw, 0]);
      telaInteira();
      gl.bindTexture(gl.TEXTURE_2D, texturas.meio);
      gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf('TB'));
      gl.bindTexture(gl.TEXTURE_2D, null);
      pintarEm('TB');
      b.por('PX', [0, (2.1 * passo) / sh]);
      telaInteira();
      segurar('TS');
      segurar('TB');
      // 3. Na tela: a sombra no que já apareceu e a folha por cima.
      naTela();
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      usar(chao);
      telaInteira();
      gl.enable(gl.DEPTH_TEST);
      usar(folha).por('LZ', 0);
      malhaDaFolha();
    },
    soltar: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}
