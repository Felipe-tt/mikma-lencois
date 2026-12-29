/**
 * O tecido na placa de vídeo (WebGL 1): a malha de perto, a luz da janela
 * projetada nas dobras, a marca, e o vento que desfia um passo e tece o outro.
 * Medidas em px da página, y para baixo, z para quem olha; luz linear.
 */
/** Quanto do pano, em larguras da crista, está desfiado atrás dela. Com ponto: é número de GLSL. */
export const RASTRO = '4.4';

const COMUM = `precision highp float;
uniform vec2 M,G;uniform float NT,Z,K,C,JN,VH;uniform vec3 L,LC,AC;uniform vec4 RE,JG;
uniform sampler2D T1,T2,TE,TX,TN,TF;uniform float VT,GA,ET;uniform vec4 RV;uniform vec3 ON;
float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
/* amostra bicúbica em 4 leituras: a grade é grossa e não pode aparecer */
void cub(vec2 uv,out vec4 w,out vec4 o){vec2 s=uv*G-.5,f=fract(s);s-=f;vec2 f2=f*f,f3=f2*f,a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f2+3.*f3)/6.,d=f3/6.,c=1.-a-b-d,g0=a+b,g1=c+d;w=vec4(g0,g1);o=vec4((s-.5+b/g0),(s+1.5+d/g1));}
vec4 le(sampler2D t,vec4 w,vec4 o){vec2 g=1./G;return (texture2D(t,o.xy*g)*w.x+texture2D(t,o.zy*g)*w.z)*w.y+(texture2D(t,o.xw*g)*w.x+texture2D(t,o.zw*g)*w.z)*w.w;}
/* jérsei: colunas de pontos em V, cada ponto um pouco diferente do vizinho */
float malha(vec2 p,float w){vec2 q=vec2(p.x/w,p.y/(w*.80));q.x+=.10*(vn(p*.09)-.5);float i=floor(q.x),x=fract(q.x)-.5,y=q.y-abs(x)*1.25+.12*h2(vec2(i,3.)),j=floor(y),f=fract(y)-.5,perna=1.-pow(abs(abs(x)*4.-1.),2.),fio=1.-4.*f*f;return (perna*.62+fio*.38)*(.86+.28*h2(vec2(i+step(0.,x)*.5,j)));}
float sdr(vec2 p,vec2 b,float r){vec2 d=abs(p)-b+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
/* o galho na frente da janela: a ponta balança mais que o pé */
float galho(vec2 p){vec2 u=(p-JG.xy)/(VH*GA);u=vec2(u.x*.97+u.y*.24,u.y*.97-u.x*.24)+.5;
 float solto=clamp(1.1-u.x+u.y*.35,0.,1.3);
 vec2 a=vec2(sin(VT*.83+u.y*2.4)+.45*sin(VT*1.71+u.x*5.),.8*sin(VT*.67+u.x*2.8)+.5*sin(VT*1.43+u.y*6.))*.0085*solto;
 float d=step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);
 return (1.-.86*texture2D(TF,u+a).r*d)*(1.-.52*texture2D(TF,(u-.5)*.9+.5+a*1.7+vec2(.02,-.03)).g);}
/* o retângulo da janela com caixilho, de borda macia */
float janela(vec2 p){if(JN<=0.)return 1.;
 vec2 z=(p-JG.xy)/VH;z=vec2(z.x*.90+z.y*.44,z.y*.90-z.x*.44);z.x+=z.y*.10;
 float b=(.030+.018*clamp(z.y+.5,0.,1.))*clamp(JG.w*2.,.62,1.1);vec2 m=JG.zw;
 float j=smoothstep(-m.x-b,-m.x+b,z.x)*smoothstep(m.x+b,m.x-b,z.x)*smoothstep(-m.y-b,-m.y+b,z.y)*smoothstep(m.y+b,m.y-b,z.y);
 float cx=smoothstep(.010,.010+b,abs(z.x)+.004),cy=smoothstep(.008,.008+b,abs(z.y+m.y*.12));
 return mix(1.,j*(.2+.8*cx)*(.2+.8*cy)*galho(p),JN);}
/* onde está a marca: na onda, atrás da crista já é o lugar do passo novo */
vec4 MA;
/* q: ponto do pano, em px. onda: a inclinação que o vento soma às dobras. */
vec3 pano(vec2 q,vec2 onda,vec2 fc){
 vec4 w,o;cub(clamp(q/(G*C)+.5/G,.5/G,1.-.5/G),w,o);vec4 a=le(T1,w,o),b=le(T2,w,o);
 vec2 g=(vec2(a.x*256.+a.y,a.z*256.+a.w)*255./65535.-.5)*4.+onda;
 float ht=(b.x*255.-110.)/1.2,oc=b.y*2.-1.,so=b.z;
 /* a trama corre um pouco com a inclinação: dobra junto */
 vec2 m=q+g*ht*.22;
 float lon=clamp(1.1-2.2*dot(g,g),0.,1.)*smoothstep(.8,1.2,K);
 float mi=malha(m,max(3.9/Z,4.4/K)),fino=(vn(m*.9)-.5)*.6+(vn(m*2.1)-.5)*.4,barra=vn(vec2(m.x*.011,m.y*.42))-.5,nuvem=vn(m*.035)-.5;
 vec3 cor=vec3(.93,.895,.84),LL=normalize(L);
 float sombra=0.,et=0.;
 if(ET<.5){
  /* a marca, tingida no próprio pano: dobra com ele */
  vec2 e=(q+g*7./(1.+1.3*length(g))-MA.xy)/MA.zw;
  if(e.x>0.&&e.x<1.&&e.y>0.&&e.y<1.){vec4 te=texture2D(TE,e)*(.93+.07*mi);et=te.a;cor=cor*(1.-et)+te.rgb*(1.+2.6*NT);}
 }else{
  /* a etiqueta costurada, um pouco torta, com a sombra dela no lençol */
  vec2 h=MA.zw*.5,e=q+g*4./(1.+1.6*length(g))-MA.xy-h;e=vec2(e.x*.99755-e.y*.07,e.y*.99755+e.x*.07);
  float d=sdr(e,h,2.5);et=smoothstep(.7,-.7,d);
  sombra=(1.-et)*(.42*smoothstep(7.,-5.,sdr(e+normalize(L.xy)*5.,h,4.))+.18*smoothstep(3.,-1.,d));
  if(et>0.){vec4 te=texture2D(TE,(e+h)/MA.zw);
   g=g*.72+vec2(sign(e.x)*smoothstep(-3.,0.,d)*step(abs(e.y)-h.y,abs(e.x)-h.x),0.)*.5;
   float tr=.5+.25*sin(e.x*2.513)+.25*sin(e.y*3.299);
   cor=mix(cor,te.rgb*(1.+1.1*NT)*(.955+.07*tr*smoothstep(.9,1.6,K)),et);mi=mix(mi,.62,et);barra*=1.-et;}}
 vec3 N=normalize(vec3(-g,1.));
 float jan=janela(q-LL.xy/LL.z*ht*1.15);
 /* algodão: difusa que dá a volta, sem brilho de cetim, só o pelinho na quina */
 float dif=max((dot(N,LL)+.22)/(LL.z+.22),0.);dif=dif<1.?dif:1.+(dif-1.)*.55;
 float pelo=pow(1.-clamp(N.z,0.,1.),1.5)*.55,ao=clamp(1.+oc*1.05,.35,1.06);
 vec3 key=LC*dif*so*(1.-sombra)*jan;
 vec3 amb=AC*pow(vec3(ao),vec3(.74,1.,1.30))*(1.-sombra*.55)*(.93+.07*N.z)*(1.+pelo)*max(.25,1.+(.10+1.6*NT)*dot(N.xy,vec2(.35,-.6)));
 float tex=1.+lon*(mi-.62)*(.34+.14*NT)+fino*.045+barra*.022+nuvem*.022;
 /* no escuro a etiqueta guarda um pouco de luz: a marca se lê fora do luar */
 cor*=(amb+key+vec3(.074,.06,.05)*NT*et)*tex;
 cor=cor/(1.+max(cor-.92,0.)*.55);return pow(max(cor,0.),vec3(.4545))+(h2(fc)-.5)/255.;}
`;

export const TELA = `attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,.999,1);}`;

export const PLANO = `${COMUM}varying vec2 v;
/* O que está escrito, desfiado: cada fio da malha corre no vento no tempo dele. q: 0 inteiro, 1 já foi. */
vec4 fios(sampler2D t,vec2 p,vec2 d,float q){
 if(q<=0.)return texture2D(t,p/M);if(q>=1.)return vec4(0);
 float f=ET<.5?3.:2.4,l=floor(p.y/f),r=h2(vec2(l,7.)),z=h2(vec2(l*1.7,19.)),a=smoothstep(r*.38,.62+r*.38,q);
 float vai=a*a*(.35+z)*ON.y*4.6,y=p.y+(sin(p.x*.013+z*6.3+q*4.)*.75+sin(p.x*.031+r*6.3))*a*ON.y*.10;
 vec4 c=vec4(0);for(int k=0;k<9;k++){float x=p.x-d.x*vai*(.16+.105*float(k)+.05*r);c+=x<0.||x>M.x?vec4(0):texture2D(t,vec2(x,y)/M);}
 float fino=1.-pow(abs(fract(p.y/f)*2.-1.),2.);
 c=min(c/9.*(1.+1.5*a),1.);return c*mix(1.,.45+.75*fino,min(1.,a*5.))*(1.-smoothstep(.55,1.,a));}
void main(){vec2 p=vec2(v.x,1.-v.y)*M,vi=vec2(0),d=vec2(.94,.342)*ON.z;float foi=0.;MA=RE;
 if(ON.z!=0.){float w=ON.y,t=dot(p,vec2(-.342,.94)),u=(dot(p,d)-ON.x)/w+.16*sin(t*.011+ON.x*.004)+.08*sin(t*.029);
  /* a crista, e atrás dela o pano ainda balança antes de assentar */
  float on=-1.9*u*exp(-u*u*(u>0.?1.4:.9));if(u<0.)on+=.62*sin(u*2.9+t*.006)*(1.-exp(-u*u))*exp(u*.62);
  vi=(d+vec2(-d.y,d.x)*.26*sin(t*.017+u))*on*1.2;
  foi=clamp((1.-u)/${RASTRO},0.,1.);if(u>.1)MA=RV;}
 vec3 cor=pano(p,vi,gl_FragCoord.xy);
 if(ON.z!=0.){vec2 q=p+vi*ON.y*.24;vec4 a=fios(TX,q,d,foi/.62),b=fios(TN,q,-d,(1.-foi)/.66);
  float lu=clamp(1.-.5*dot(vi,normalize(L.xy)),.55,1.15);cor=cor*(1.-a.a)+a.rgb*lu;cor=cor*(1.-b.a)+b.rgb*lu;}
 gl_FragColor=vec4(cor,1.);}`;
