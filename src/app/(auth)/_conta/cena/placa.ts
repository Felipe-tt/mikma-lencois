import type { Janela, Luz, Retangulo } from './luz';
import type { Medidas } from './medidas';
import type { Relevo } from './relevo';
import { PLANO, TELA } from './tecido';

/** As texturas, cada uma sempre na mesma unidade: relevo (2), marca, o texto que sai, o que chega e os galhos. */
const TEXTURAS = ['T1', 'T2', 'TE', 'TX', 'TN', 'TF'] as const;
type Textura = (typeof TEXTURAS)[number];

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
    gl.bindAttribLocation(p, 0, 'a');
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
  const plano = programa(TELA, PLANO);
  if (!gl.getProgramParameter(plano.p, gl.LINK_STATUS)) return null;

  const texturas = Object.fromEntries(
    TEXTURAS.map(nome => {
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
  ) as Record<Textura, WebGLTexture>;
  const segurar = (nome: Textura) => {
    gl.activeTexture(gl.TEXTURE0 + TEXTURAS.indexOf(nome));
    gl.bindTexture(gl.TEXTURE_2D, texturas[nome]);
  };
  TEXTURAS.forEach(segurar);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  const tudo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tudo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.useProgram(plano.p);
  TEXTURAS.forEach((nome, i) => gl.uniform1i(gl.getUniformLocation(plano.p, nome), i));

  let comum: Record<string, number | readonly number[]> = {};
  /** Só as cores: o céu muda sem refazer o pano. */
  function iluminar(luz: Luz) {
    Object.assign(comum, { NT: luz.noite, JN: luz.forca, L: luz.dir, LC: luz.chave, AC: luz.ambiente });
  }

  return {
    /** Tamanho da tela em pontos por px da página. */
    vestir(m: Medidas, r: Relevo, luz: Luz, densidade: number) {
      tela.width = Math.round(m.W * densidade);
      tela.height = Math.round(m.H * densidade);
      gl.viewport(0, 0, tela.width, tela.height);
      const e = m.etiqueta;
      comum = {
        M: [m.W, m.H],
        G: [r.gx, r.gy],
        C: r.casa,
        K: tela.width / m.W,
        Z: m.z,
        VH: m.V,
        GA: m.largo ? 1.25 : 0.82,
        VT: comum.VT ?? 0,
        ET: m.largo ? 0 : 1,
        RE: [e.x, e.y, e.w, e.h],
        RV: [e.x, e.y, e.w, e.h],
        ON: [0, 1, 0],
      };
      iluminar(luz);
    },
    iluminar,
    imagem(nome: Exclude<Textura, 'T1' | 'T2'>, c: TexImageSource) {
      segurar(nome);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    },
    /** A onda da troca de passo (cena/onda.ts) e o lugar que a marca tinha antes dela. */
    onda(frente: readonly number[] | null, velha?: Retangulo) {
      comum.ON = frente ?? [0, 1, 0];
      if (velha) comum.RV = [velha.x, velha.y, velha.w, velha.h];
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
    lencol(janela: Janela, luz: readonly number[]) {
      for (const [nome, v] of Object.entries({ ...comum, JG: janela, L: luz })) plano.por(nome, v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    soltar: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}
