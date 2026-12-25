import { MAP_FS, MAP_H, MAP_W } from './attention';
import type { ScanWindow } from './windows';

/**
 * Tira de um quadro do vídeo a imagem de uma janela (recorte + escala) e,
 * se pedido, passa o filtro de realce. Tudo na GPU (WebGL2): o quadro sobe
 * uma vez só como textura e cada janela é só um desenho, de 1 a 3 ms.
 *
 * O realce é um limiar adaptativo suave: cada pixel é comparado com a
 * média de três anéis em volta (perto, médio e longe), dividido pelo contraste
 * local, depois de uma passada de nitidez. Etiqueta com reflexo, sombra,
 * papel térmico apagado ou foco meio mole vira preto no branco.
 *
 * Sem WebGL2, cai no createImageBitmap (recorte e escala) com um filtro
 * de contraste do canvas 2D no lugar do realce.
 */
/** Um quadro da câmera: o <video> (na página) ou um VideoFrame (no worker). `n` muda a cada quadro novo. */
export interface Frame {
  img: HTMLVideoElement | VideoFrame;
  w: number;
  h: number;
  n: number;
}

export interface Cropper {
  /** A textura só sobe quando `q.n` muda; várias janelas do mesmo quadro saem dela. */
  tirar(q: Frame, j: ScanWindow): Promise<ImageBitmap>;
  /** Mapa de atenção do quadro (ver attention.ts), MAPA_W x MAPA_H em RGBA; null sem GPU. */
  mapa(q: Frame): Uint8Array | null;
  fechar(): void;
}

const VS = `#version 300 es
in vec2 p;
uniform vec4 r;
out vec2 uv;
void main() {
  uv = r.xy + vec2(p.x * .5 + .5, .5 - p.y * .5) * r.zw;
  gl_Position = vec4(p, 0., 1.);
}`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D t;
uniform vec2 px;     // um pixel da saída, em uv
uniform float realce;
uniform float reduz; // > 1: a saída é menor que o recorte (tira média)
in vec2 uv;
out vec4 o;
float L(vec2 q) { return dot(texture(t, q).rgb, vec3(.299, .587, .114)); }
float Lm(vec2 q) {
  if (reduz <= 1.25) return L(q);
  vec2 d = px * .25;
  return (L(q + vec2(-d.x, -d.y)) + L(q + vec2(d.x, -d.y)) + L(q + vec2(-d.x, d.y)) + L(q + vec2(d.x, d.y))) * .25;
}
void main() {
  float c = Lm(uv);
  if (realce < .5) { o = vec4(c, c, c, 1.); return; }
  float b = (L(uv + vec2(px.x, 0.)) + L(uv - vec2(px.x, 0.)) + L(uv + vec2(0., px.y)) + L(uv - vec2(0., px.y))) * .25;
  float s = c + 1.1 * (c - b);
  // Média e contraste em três anéis (perto, médio, longe): o QR pode ter
  // módulos de 3 ou de 15 pixels, e o anel longe sai do meio do olho.
  float m = 0., m2 = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .7853982 + .39;
    vec2 d = vec2(cos(a), sin(a)) * px;
    float v1 = L(uv + d * 5.), v2 = L(uv + d * 12.), v3 = L(uv + d * 26.);
    m += v1 + v2 + v3; m2 += v1 * v1 + v2 * v2 + v3 * v3;
  }
  m /= 24.; m2 /= 24.;
  float dp = sqrt(max(m2 - m * m, 0.));
  // O piso do contraste segura o ruído do sensor nas áreas lisas.
  float n = (s - m) / max(dp * 2., .09);
  float v = clamp(.5 + n * .55, 0., 1.);
  o = vec4(v, v, v, 1.);
}`;

type Surface = OffscreenCanvas | HTMLCanvasElement;
function newSurface(): Surface {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
}
function bitmapOf(canvas: Surface): Promise<ImageBitmap> {
  if ('transferToImageBitmap' in canvas) return Promise.resolve(canvas.transferToImageBitmap());
  return createImageBitmap(canvas);
}

function glCropper(): Cropper | null {
  const canvas = newSurface();
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  const sh = (kind: number, src: string) => {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aP = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(aP);
  gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uR = gl.getUniformLocation(prog, 'r');
  const uPx = gl.getUniformLocation(prog, 'px');
  const uEnhance = gl.getUniformLocation(prog, 'realce');
  const uReduce = gl.getUniformLocation(prog, 'reduz');
  let uploaded = -1,
    tw = 0,
    th = 0;
  const upload = (q: Frame) => {
    if (uploaded === q.n && tw === q.w && th === q.h) return;
    if (tw !== q.w || th !== q.h) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, q.img);
      tw = q.w;
      th = q.h;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, q.img);
    }
    uploaded = q.n;
  };

  // Mapa de atenção: outro programa, desenhado numa textura pequena e lido de volta.
  const mapProgram = gl.createProgram()!;
  gl.attachShader(mapProgram, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(mapProgram, sh(gl.FRAGMENT_SHADER, MAP_FS));
  gl.linkProgram(mapProgram);
  const mapOk = !!gl.getProgramParameter(mapProgram, gl.LINK_STATUS);
  const uCell = gl.getUniformLocation(mapProgram, 'cel');
  const uRM = gl.getUniformLocation(mapProgram, 'r');
  const mapTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, mapTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, MAP_W, MAP_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mapTexture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const readBuf = new Uint8Array(MAP_W * MAP_H * 4);

  return {
    mapa(q) {
      if (!mapOk || gl.isContextLost()) return null;
      upload(q);
      gl.useProgram(mapProgram);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, MAP_W, MAP_H);
      gl.uniform4f(uRM, 0, 0, 1, 1);
      gl.uniform2f(uCell, 1 / MAP_W, 1 / MAP_H);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.readPixels(0, 0, MAP_W, MAP_H, gl.RGBA, gl.UNSIGNED_BYTE, readBuf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(prog);
      return readBuf;
    },
    async tirar(q, j) {
      if (gl.isContextLost()) throw new Error('gl perdido');
      const vw = q.w,
        vh = q.h;
      upload(q);
      if (canvas.width !== j.ow) canvas.width = j.ow;
      if (canvas.height !== j.oh) canvas.height = j.oh;
      gl.viewport(0, 0, j.ow, j.oh);
      gl.uniform4f(uR, j.x / vw, j.y / vh, j.w / vw, j.h / vh);
      gl.uniform2f(uPx, j.w / vw / j.ow, j.h / vh / j.oh);
      gl.uniform1f(uEnhance, j.realce ? 1 : 0);
      gl.uniform1f(uReduce, j.w / j.ow);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return bitmapOf(canvas);
    },
    fechar() {
      gl.deleteTexture(tex);
      gl.deleteTexture(mapTexture);
      gl.deleteFramebuffer(fbo);
      gl.deleteProgram(mapProgram);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      (gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
    },
  };
}

export function recorte2d(): Cropper {
  const canvas = newSurface();
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  return {
    async tirar(q, j) {
      if (!j.realce || !ctx) {
        return createImageBitmap(q.img, j.x, j.y, j.w, j.h, {
          resizeWidth: j.ow,
          resizeHeight: j.oh,
          resizeQuality: 'medium',
        });
      }
      if (canvas.width !== j.ow) canvas.width = j.ow;
      if (canvas.height !== j.oh) canvas.height = j.oh;
      ctx.filter = 'grayscale(1) contrast(1.8)';
      ctx.drawImage(q.img, j.x, j.y, j.w, j.h, 0, 0, j.ow, j.oh);
      return bitmapOf(canvas);
    },
    mapa: () => null,
    fechar() {
      /* nada */
    },
  };
}

export function createCropper(): Cropper {
  try {
    return glCropper() ?? recorte2d();
  } catch {
    return recorte2d();
  }
}
