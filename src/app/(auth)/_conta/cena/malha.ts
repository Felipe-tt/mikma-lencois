import type { Janela, Luz } from './luz';
import type { MedidasDaCena } from './medidas';
import { estender } from './planejar';

/**
 * O lençol em WebGL: as dobras vêm prontas de relevo.ts e aqui só entra a luz
 * (a janela com o caixilho, a sombra das dobras) e a malha de jérsei. Só
 * desenha quando pedem.
 */
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `precision highp float;
uniform sampler2D uInclina,uAltura,uMalha;uniform vec2 uGrade,uPag;uniform float uCasa,uRatio,uV,uAmp,uBarra,uTensao,uLargo,uNoite,uForca;
uniform vec3 uLuz,uCorLuz,uAmbiente,uDedo;uniform vec2 uOnda;uniform vec4 uForma,uEtiq,uCampo,uJanela;
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(fract(sin(i*12.9898)*43758.5453),fract(sin((i+1.)*12.9898)*43758.5453),f)*2.-1.;}
// A grade é grossa e não pode aparecer: bicúbica em quatro leituras.
void cub(vec2 uv,out vec4 w,out vec4 o){vec2 s=uv*uGrade-.5,f=fract(s);s-=f;
  vec2 f2=f*f,f3=f2*f,a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f2+3.*f3)/6.,d=f3/6.,c=1.-a-b-d,g0=a+b,g1=c+d;
  w=vec4(g0,g1);o=vec4((s-.5+b/g0),(s+1.5+d/g1))/uGrade.xyxy;}
vec4 le(sampler2D t,vec4 w,vec4 o){
  return (texture2D(t,o.xy)*w.x+texture2D(t,o.zy)*w.z)*w.y+(texture2D(t,o.xw)*w.x+texture2D(t,o.zw)*w.z)*w.w;}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uPag.y*uRatio-gl_FragCoord.y)/uRatio;
  vec4 w,o;cub(p/(uGrade*uCasa)+.5/uGrade,w,o);vec4 a=le(uInclina,w,o),b=le(uAltura,w,o);
  vec2 g=(vec2(a.x*256.+a.y,a.z*256.+a.w)*255./65535.-.5)*4.;
  // Debaixo do texto o pano fica passado: menos dobra, mais leitura. A barra também é mais firme.
  vec2 d=max(abs(p-uForma.xy)-uForma.zw,0.);d.x*=mix(1.6,1.,uLargo);
  float solto=mix(.13,1.,smoothstep(-10.,mix(56.,110.,uLargo),length(d)));
  solto*=mix(.22,1.,smoothstep(uBarra-6.,uBarra+56.,p.y))*uAmp;
  g*=solto;float alt=(b.x*255.-110.)/1.2*solto,oc=(b.y*2.-1.)*solto,so=mix(1.,b.z,min(1.,solto));
  // Barra do lençol: tecido dobrado em dois, com um degrau na costura.
  float y=p.y-uBarra;
  g.y+=.42*exp(-pow((y-9.)/3.2,2.))-.10*exp(-pow((y+16.)/16.,2.));
  g.x+=.10*n1(p.x*.16)*exp(-pow((y+3.)/13.,2.))+.07*n1(p.x*.31+9.)*exp(-pow((y-2.)/7.,2.));
  oc-=.20*exp(-pow((y-12.)/5.,2.));
  // Franzido que a linha faz em volta da etiqueta e debaixo do campo.
  vec2 e=abs(p-uEtiq.xy)-uEtiq.zw;float de=max(e.x,e.y);
  float s=e.x>e.y?p.y:p.x;float fr=exp(-max(de,0.)/(13.+13.*n1(s*.06+40.)+8.))*step(-4.,de)*smoothstep(2.,30.,abs(e.x-e.y));
  g+=(e.x>e.y?vec2(0.,1.):vec2(1.,0.))*fr*n1(s*.05+3.)*(.13+.07*uTensao);
  float fc=exp(-abs(p.y-uCampo.z)/9.)*smoothstep(uCampo.x-14.,uCampo.x,p.x)*smoothstep(uCampo.y+14.,uCampo.y,p.x);
  g.x+=fc*n1(p.x*.13)*.16*uCampo.w;
  // Onda de ar que corre por baixo do lençol: a luz da janela dobra em cima dela.
  float v=(p.y+p.x*.22+18.*sin(p.x*.011)-uOnda.x)/130.,ar=uOnda.y*exp(-v*v)*mix(.45,1.,smoothstep(0.,90.,length(d)));
  g-=vec2(.22,1.)*v*ar*1.1;g.x+=ar*.10*n1(p.x*.018+2.);alt+=ar*54.;
  // A mão pousada no lençol.
  vec2 q=(p-uDedo.xy)/64.;float f=uDedo.z*exp(-dot(q,q));
  g+=q*f*.62;alt-=f*12.;oc-=.07*f;
  vec3 N=normalize(vec3(-g,1.)),L=normalize(uLuz);
  // A janela com o caixilho, projetada sobre o relevo. A conta é a de luz.ts.
  vec2 z=(p-L.xy/L.z*alt*1.15-uJanela.xy)/uV;z=vec2(z.x*.90+z.y*.44,z.y*.90-z.x*.44);z.x+=z.y*.10;
  float bl=(.030+.018*clamp(z.y+.5,0.,1.))*clamp(uJanela.w*2.,.62,1.1);
  vec2 me=uJanela.zw,dn=1.-smoothstep(me-bl,me+bl,abs(z));float jan=dn.x*dn.y;
  jan*=.25+.75*smoothstep(.01,.01+bl*1.2,abs(z.x));
  for(int i=-1;i<2;i++)jan*=.25+.75*smoothstep(.01,.01+bl*1.2,abs(z.y-float(i)*me.y*.5));
  jan=mix(1.,jan,uForca);
  // Algodão: a luz dá a volta na dobra, sem brilho de cetim, só o pelinho na quina.
  float cru=max((dot(N,L)+.22)/(L.z+.22),0.);cru=cru<1.?cru:1.+(cru-1.)*.55;
  vec3 aoc=pow(vec3(clamp(1.+oc*1.05,.35,1.06)),vec3(.74,1.,1.30));
  vec3 luz=uCorLuz*cru*so*jan
    +uAmbiente*aoc*(.93+.07*N.z)*(1.+pow(1.-N.z,1.5)*.55)*(1.+mix(.62,1.5,uNoite)*dot(N.xy,vec2(.35,-.6)));
  // Malha: acompanha o pano, encolhe na encosta e aparece mais na luz rasante.
  float k=texture2D(uMalha,(p+g*7.)/128.,-.6).r-.5;
  vec3 c=vec3(.905,.862,.785)*luz*(1.+k*mix(.34,.5,uNoite)*(.8+.7*length(g)));
  c/=1.+max(c-.92,0.)*.55;
  float r=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  gl_FragColor=vec4(pow(max(c,0.),vec3(.4545))+(r-.5)/160.,1.);}`;

export interface Quadro {
  /** Quanto o lençol está amarrotado (1 = na chegada). */
  amp: number;
  tensao: number;
  dedo: { x: number; y: number; f: number };
  campo: { x0: number; x1: number; y: number; f: number };
  /** Onda de ar que corre por baixo do pano: posição e força. */
  onda: { p: number; f: number };
  janela: Janela;
}
export interface Malha {
  /** A página mudou de tamanho: refaz as dobras (fora da tela principal). */
  estender(E: MedidasDaCena): Promise<void>;
  lugares(E: MedidasDaCena): void;
  desenhar(q: Quadro): void;
  /** Tempo real de um quadro, em ms (espera a placa terminar). */
  cronometrar(q: Quadro): number;
  /** Menos pixels no aparelho lento. Devolve false quando já está no mínimo. */
  aliviar(): boolean;
  /** Fica como está: nada mais redesenha o lençol. */
  parar(): void;
  soltar(): void;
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

export async function criarMalha(canvas: HTMLCanvasElement, luz: Luz): Promise<Malha | null> {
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
  const [ponto, ligou] = await Promise.all([imagem('/brand/entrar/malha.webp'), compilado(gl, prog)]);
  if (!ligou) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const lugar = new Map<string, WebGLUniformLocation | null>();
  const u = (nome: string) => {
    if (!lugar.has(nome)) lugar.set(nome, gl.getUniformLocation(prog, nome));
    return lugar.get(nome) ?? null;
  };
  ['uInclina', 'uAltura', 'uMalha'].forEach((nome, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.uniform1i(u(nome), i);
    const repete = i === 2 ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repete);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repete);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, i === 2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, ponto);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform3fv(u('uLuz'), luz.dir);
  gl.uniform3fv(u('uCorLuz'), luz.janela);
  gl.uniform3fv(u('uAmbiente'), luz.ambiente);
  gl.uniform1f(u('uForca'), luz.forca);
  gl.uniform1f(u('uNoite'), luz.escuro ? 1 : 0);

  let [W, H, teto] = [1, 1, 1.75];
  let perdida = false; // ou parada de propósito
  let vez = 0;
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    perdida = true;
    canvas.hidden = true;
  });
  function tamanho() {
    const pixels = W < 900 ? 1.1e6 : 2.6e6;
    const ratio = Math.min(teto, devicePixelRatio || 1, Math.sqrt(pixels / (W * H)));
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.uniform1f(u('uRatio'), ratio);
    gl!.uniform2f(u('uPag'), W, canvas.height / ratio);
  }
  const malha: Malha = {
    async estender(E) {
      if (E.W === W && E.H === H) return;
      const minha = ++vez;
      const r = await estender({ W: E.W, H: E.H, V: E.V, largo: E.largo, luz: luz.dir });
      if (minha !== vez) return;
      [W, H] = [E.W, E.H];
      tamanho();
      [r.inclinacao, r.altura].forEach((dados, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, r.gx, r.gy, 0, gl.RGBA, gl.UNSIGNED_BYTE, dados);
      });
      gl.uniform2f(u('uGrade'), r.gx, r.gy);
      gl.uniform1f(u('uCasa'), r.casa);
      gl.uniform1f(u('uV'), E.V);
      gl.uniform1f(u('uLargo'), E.largo ? 1 : 0);
    },
    lugares({ barra, etiqueta: e, forma: f }) {
      gl.uniform1f(u('uBarra'), barra);
      gl.uniform4f(u('uEtiq'), e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2);
      gl.uniform4f(u('uForma'), f.x + f.w / 2, f.y + f.h / 2, f.w / 2, f.h / 2);
    },
    desenhar({ amp, tensao, dedo, campo, onda, janela: j }) {
      if (perdida) return;
      gl.uniform2f(u('uOnda'), onda.p, onda.f);
      gl.uniform1f(u('uAmp'), amp);
      gl.uniform1f(u('uTensao'), tensao);
      gl.uniform3f(u('uDedo'), dedo.x, dedo.y, dedo.f);
      gl.uniform4f(u('uCampo'), campo.x0, campo.x1, campo.y, campo.f);
      gl.uniform4f(u('uJanela'), j.x, j.y, j.w, j.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    cronometrar(q) {
      const t = performance.now();
      malha.desenhar(q);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // espera a placa
      return performance.now() - t;
    },
    aliviar() {
      if (teto <= 0.75) return false;
      teto = Math.max(0.75, Math.min(teto, canvas.width / W) * 0.72);
      tamanho();
      return true;
    },
    parar() {
      perdida = true;
    },
    soltar: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
  return malha;
}
