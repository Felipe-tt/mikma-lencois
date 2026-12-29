/**
 * O lençol em WebGL: as dobras vêm de uma simulação (public/brand/entrar/
 * dobras-*.webp guarda a inclinação do pano em R e G e a oclusão em B) e a
 * malha de jérsei vai por cima. Só desenha quando pedem.
 */
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `precision highp float;
uniform sampler2D uDobras,uMalha;uniform vec2 uPag;uniform vec4 uCorte;uniform float uRatio,uAmp,uBarra,uTensao;
uniform vec3 uLuz,uCorLuz,uCorSombra,uDedo;uniform vec2 uOnda;uniform vec4 uForma,uEtiq,uCampo;
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(fract(sin(i*12.9898)*43758.5453),fract(sin((i+1.)*12.9898)*43758.5453),f)*2.-1.;}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uPag.y*uRatio-gl_FragCoord.y)/uRatio;
  vec3 m=texture2D(uDobras,p*uCorte.xy+uCorte.zw).rgb;
  vec2 g=(m.rg-.502)*1.8;
  // Debaixo do texto o pano fica mais passado: menos dobra, mais leitura.
  vec2 d=max(abs(p-uForma.xy)-uForma.zw,0.);float passado=smoothstep(70.,0.,length(d));
  float amp=uAmp*mix(1.,.42,passado);g*=amp;
  float oc=mix(1.,.3+.7*m.b,min(1.,amp));
  // Barra do lençol: tecido dobrado em dois, com um degrau na costura.
  float y=p.y-uBarra;
  g.y+=.42*exp(-pow((y-9.)/3.2,2.))-.10*exp(-pow((y+16.)/16.,2.));
  g.x+=.10*n1(p.x*.16)*exp(-pow((y+3.)/13.,2.))+.07*n1(p.x*.31+9.)*exp(-pow((y-2.)/7.,2.));
  oc*=1.-.20*exp(-pow((y-12.)/5.,2.));
  // Franzido que a linha faz em volta da etiqueta e debaixo do campo.
  vec2 e=abs(p-uEtiq.xy)-uEtiq.zw;float de=max(e.x,e.y);
  float s=e.x>e.y?p.y:p.x;float fr=exp(-max(de,0.)/(13.+13.*n1(s*.06+40.)+8.))*step(-4.,de)*smoothstep(2.,30.,abs(e.x-e.y));
  vec2 dir=e.x>e.y?vec2(0.,1.):vec2(1.,0.);
  g+=dir*fr*n1(s*.05+3.)*(.13+.07*uTensao);
  float fc=exp(-abs(p.y-uCampo.z)/9.)*smoothstep(uCampo.x-14.,uCampo.x,p.x)*smoothstep(uCampo.y+14.,uCampo.y,p.x);
  g.x+=fc*n1(p.x*.13)*.16*uCampo.w;
  // Onda de ar que corre por baixo quando o lençol é puxado pela linha.
  float w=(p.y+p.x*.22+18.*sin(p.x*.011)-uOnda.x)/130.,o=uOnda.y*exp(-w*w)*mix(1.,.6,passado);
  g+=vec2(.22,1.)*w*o*1.25;g.x+=o*.10*n1(p.x*.018+2.);
  // A mão pousada no lençol.
  vec2 q=(p-uDedo.xy)/64.;float f=uDedo.z*exp(-dot(q,q));
  g+=q*f*.62;oc*=1.-.07*f;
  vec3 N=normalize(vec3(-g,1.));
  float l=dot(N,uLuz);
  float dif=clamp(l*.5+.5,0.,1.),zen=uLuz.z*.5+.5;
  float luz=clamp(1.-(zen-dif)*2.9,0.,1.1);
  // Malha: acompanha o pano, encolhe na encosta e aparece mais na luz rasante.
  float k=texture2D(uMalha,(p+g*7.)/128.,-.6).r-.5;
  float ras=.75+1.5*length(g);
  vec3 c=mix(uCorSombra,uCorLuz,clamp(luz*oc,0.,1.1));
  c*=1.+k*.26*ras;
  c+=uCorLuz*pow(1.-N.z,2.)*.10;
  float r=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  gl_FragColor=vec4(c+(r-.5)/160.,1.);}`;

export interface Quadro {
  /** Quanto o lençol está amarrotado (1 = na chegada). */
  amp: number;
  tensao: number;
  dedo: { x: number; y: number; f: number };
  campo: { x0: number; x1: number; y: number; f: number };
  /** Onda de ar que corre por baixo do pano: posição e força. */
  onda: { p: number; f: number };
}
interface Caixa {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Malha {
  tamanho(w: number, h: number): void;
  lugares(l: { barra: number; etiqueta: Caixa; forma: Caixa }): void;
  desenhar(q: Quadro): void;
  /** Aparelho lento desenha menos pixels; lento demais, devolve false e fica o quadro parado. */
  serve(q: Quadro): boolean;
  soltar(): void;
}

/** Luz de cada hora: direção, cor do lado claro e cor do lado de sombra. */
function luzDaHora(h: number, escuro: boolean) {
  const luz = (dir: number[], clara: number[], sombra: number[]) => {
    const n = Math.hypot(...dir);
    return { dir: dir.map(v => v / n), clara: clara.map(v => v / 255), sombra: sombra.map(v => v / 255) };
  };
  if (escuro) return luz([0.62, -0.62, 0.62], [71, 60, 52], [8, 6, 7]);
  if (h >= 5 && h < 11) return luz([-0.62, -0.5, 0.68], [248, 242, 231], [158, 145, 135]);
  if (h >= 11 && h < 16) return luz([-0.42, -0.62, 0.78], [247, 242, 232], [158, 144, 131]);
  if (h >= 16 && h < 19) return luz([0.72, -0.34, 0.62], [251, 237, 215], [162, 138, 122]);
  return luz([0.5, -0.62, 0.7], [246, 234, 214], [150, 130, 112]);
}

async function imagem(src: string) {
  const i = new Image();
  i.src = src;
  await i.decode();
  return i;
}

function programa(gl: WebGLRenderingContext) {
  const prog = gl.createProgram();
  for (const [tipo, fonte] of [
    [gl.VERTEX_SHADER, VS],
    [gl.FRAGMENT_SHADER, FS],
  ] as const) {
    const s = gl.createShader(tipo);
    if (!s) return null;
    gl.shaderSource(s, fonte);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'a');
  gl.linkProgram(prog);
  return prog;
}

/** Espera o shader compilar sem segurar a página, onde o navegador avisa. */
async function compilado(gl: WebGLRenderingContext, prog: WebGLProgram) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  if (ext) {
    for (let i = 0; i < 100 && !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR); i++) {
      await new Promise(ok => setTimeout(ok, 30));
    }
  }
  return Boolean(gl.getProgramParameter(prog, gl.LINK_STATUS));
}

export async function criarMalha(
  canvas: HTMLCanvasElement,
  { largo, hora, escuro }: { largo: boolean; hora: number; escuro: boolean },
): Promise<Malha | null> {
  // Sem placa de vídeo de verdade, fica o quadro parado do CSS.
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const prog = programa(gl);
  if (!prog) return null;
  const [dobras, ponto] = await Promise.all([
    imagem(`/brand/entrar/dobras-${largo ? 'paisagem' : 'retrato'}.webp`),
    imagem('/brand/entrar/malha.webp'),
    compilado(gl, prog),
  ]);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = (nome: string) => gl.getUniformLocation(prog, nome);
  const textura = (n: number, im: HTMLImageElement, repete: boolean) => {
    gl.activeTexture(gl.TEXTURE0 + n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
    const w = repete ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    if (repete) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, repete ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  textura(0, dobras, false);
  textura(1, ponto, true);
  gl.uniform1i(u('uDobras'), 0);
  gl.uniform1i(u('uMalha'), 1);
  const luz = luzDaHora(hora, escuro);
  gl.uniform3fv(u('uLuz'), luz.dir);
  gl.uniform3fv(u('uCorLuz'), luz.clara);
  gl.uniform3fv(u('uCorSombra'), luz.sombra);
  const U = {
    pag: u('uPag'),
    corte: u('uCorte'),
    ratio: u('uRatio'),
    amp: u('uAmp'),
    barra: u('uBarra'),
    tensao: u('uTensao'),
    dedo: u('uDedo'),
    onda: u('uOnda'),
    forma: u('uForma'),
    etiq: u('uEtiq'),
    campo: u('uCampo'),
  };
  let [W, H, teto] = [1, 1, 1.5];
  let perdida = false;
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    perdida = true;
    canvas.hidden = true;
  });
  const malha: Malha = {
    tamanho(w, h) {
      [W, H] = [w, h];
      const pixels = w < 900 ? 1.7e6 : 2.9e6;
      const ratio = Math.min(teto, Math.max(1, devicePixelRatio), Math.sqrt(pixels / (w * h)));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(U.ratio, ratio);
      gl.uniform2f(U.pag, w, canvas.height / ratio);
      const e = Math.max(w / dobras.width, h / dobras.height);
      const sx = 1 / (dobras.width * e);
      gl.uniform4f(U.corte, sx, 1 / (dobras.height * e), (1 - w * sx) / 2, 0);
    },
    lugares({ barra, etiqueta: e, forma: f }) {
      gl.uniform1f(U.barra, barra);
      gl.uniform4f(U.etiq, e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2);
      gl.uniform4f(U.forma, f.x + f.w / 2, f.y + f.h / 2, f.w / 2 - 20, f.h / 2 - 20);
    },
    desenhar({ amp, tensao, dedo, campo, onda }) {
      if (perdida) return;
      gl.uniform2f(U.onda, onda.p, onda.f);
      gl.uniform1f(U.amp, amp);
      gl.uniform1f(U.tensao, tensao);
      gl.uniform3f(U.dedo, dedo.x, dedo.y, dedo.f);
      gl.uniform4f(U.campo, campo.x0, campo.x1, campo.y, campo.f);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    serve(q) {
      // Tempo real de um quadro: ler um pixel espera a placa terminar.
      const medir = () => {
        const t = performance.now();
        malha.desenhar(q);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return performance.now() - t;
      };
      medir();
      if (medir() <= 22) return true;
      teto = 1;
      malha.tamanho(W, H);
      return medir() <= 34;
    },
    soltar: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
  return malha;
}
