/**
 * O tecido na placa de vídeo (WebGL 1): a malha de perto, a luz da janela
 * projetada nas dobras e a etiqueta. As mesmas contas pintam o lençol parado
 * (PLANO) e a folha que se vira por cima dele (FOLHA, ver virada.ts).
 * Medidas em px da página, y para baixo, z para quem olha; luz linear.
 */
const COMUM = `precision highp float;
uniform vec2 M,G;uniform float NT,K,C,JN,AB,VH;uniform vec3 L,LC,AC;uniform vec4 RE,JG;
uniform sampler2D T1,T2,TE,TS,TB,TX,TF;uniform float VT,GA,ET;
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
/* a sombra que a folha no ar joga: nítida onde ela encosta, macia onde sobe */
float sombraDaFolha(vec2 p){vec2 u=p/M,e=1.6/(M/4.);
 float n=(texture2D(TS,u).a*2.+texture2D(TS,u+vec2(e.x,0)).a+texture2D(TS,u-vec2(e.x,0)).a+texture2D(TS,u+vec2(0,e.y)).a+texture2D(TS,u-vec2(0,e.y)).a)/6.;
 vec4 b=texture2D(TB,u);float h=b.r/max(b.a,.02)*400.;return mix(n,b.a,smoothstep(6.,70.,h));}
/* q: ponto do tecido. P: onde ele está. X, Y: para onde vão os eixos do tecido.
   lado: 1 direito, -1 avesso. ar: 0 deitado, 1 no ar. som: sombra que cai nele. */
vec3 pano(vec2 q,vec3 P,vec3 X,vec3 Y,float lado,float ar,float som,vec2 vinco,vec2 fc){
 vec4 w,o;cub(clamp(q/(G*C)+.5/G,.5/G,1.-.5/G),w,o);vec4 a=le(T1,w,o),b=le(T2,w,o);
 vec2 g=(vec2(a.x*256.+a.y,a.z*256.+a.w)*255./65535.-.5)*4.*(1.-.45*ar)+vinco;
 float ht=(b.x*255.-110.)/1.2,oc=(b.y*2.-1.)*(1.-.6*ar),so=mix(b.z,1.,ar);
 /* a trama corre um pouco com a inclinação: dobra junto */
 vec2 m=q+g*ht*.22;
 float w0=max(3.9,4.4/K),lon=clamp(1.1-2.2*dot(g,g),0.,1.)*smoothstep(.8,1.2,K)*mix(1.,abs(X.x),ar);
 float mi=malha(lado>0.?m:m*vec2(1.,-1.)+vec2(w0*.5,0.),w0),fino=(vn(m*.9)-.5)*.6+(vn(m*2.1)-.5)*.4,barra=vn(vec2(m.x*.011,m.y*.42))-.5,nuvem=vn(m*.035)-.5;
 if(lado<0.)mi=1.18-mi;
 vec3 cor=vec3(.93,.895,.84);
 /* a marca, tingida no próprio pano: dobra com ele */
 vec3 LL=normalize(L);float sombra=som,et=0.;
 vec2 lf=normalize(L.xy);
 if(lado>0.&&ar<1.&&ET<.5){vec2 e=(q+g*7./(1.+1.3*length(g))-RE.xy)/RE.zw;
  if(e.x>0.&&e.x<1.&&e.y>0.&&e.y<1.){vec4 te=texture2D(TE,e)*(1.-ar)*(.93+.07*mi);et=te.a;cor=cor*(1.-et)+te.rgb*(1.+2.6*NT);}}
 if(lado>0.&&ar<1.&&ET>.5){
  vec2 e=q+g*4./(1.+1.6*length(g))-RE.xy-RE.zw*.5;e=vec2(e.x*.99755-e.y*.07,e.y*.99755+e.x*.07);
  float na=smoothstep(.7,-.7,sdr(e,RE.zw*.5,2.5))*(1.-ar);
  float ds=(1.-na)*(.42*smoothstep(7.,-5.,sdr(e+lf*5.,RE.zw*.5,4.))+.18*smoothstep(3.,-1.,sdr(e,RE.zw*.5,2.5)));
  sombra=max(sombra,ds*(1.-ar));
  et=na;
  if(na>0.){vec4 te=texture2D(TE,(e+RE.zw*.5)/RE.zw);vec2 bd=e/(RE.zw*.5);
   g=g*.72+vec2(sign(bd.x)*smoothstep(-3.,0.,sdr(e,RE.zw*.5,2.5))*step(abs(e.y)-RE.w*.5,abs(e.x)-RE.z*.5),0.)*.5;
   float tr=.5+.25*sin(e.x*2.513)+.25*sin(e.y*3.299);
   cor=mix(cor,te.rgb*(1.+1.1*NT)*(.955+.07*tr*smoothstep(.9,1.6,K)),na);mi=mix(mi,.62,na);barra*=1.-na;}}
 vec3 N=normalize(normalize(cross(X,Y))-g.x*X-g.y*Y)*lado;
 float jan=janela(P.xy-LL.xy/LL.z*(P.z+ht)*1.15),lam=1.;
 if(AB>0.){vec2 z=(P.xy-vec2(M.x*.88,VH*.06))/VH;lam=mix(1.,.30+.98*exp(-dot(z,z)*1.25),AB);}
 /* algodão: difusa que dá a volta, sem brilho de cetim, só o pelinho na quina;
    no ar, um pouco da luz atravessa */
 float dir=dot(N,LL),dif=max((dir+.22)/(LL.z+.22),0.);dif=dif<1.?dif:1.+(dif-1.)*.55;dif+=ar*max(-dir,0.)*.24;
 float pelo=pow(1.-clamp(N.z,0.,1.),1.5)*.55,ao=clamp(1.+oc*1.05,.35,1.06);
 vec3 key=LC*dif*so*(1.-sombra)*jan*lam;
 vec3 amb=AC*pow(vec3(ao),vec3(.74,1.,1.30))*(1.-sombra*.55)*(.93+.07*N.z)*(1.+pelo)*max(.25,1.+(.10+1.6*NT+.62*ar*(1.-NT))*dot(N.xy,mix(vec2(.35,-.6),vec2(-.5,-.6),ar*(1.-NT))))*mix(1.,.55+.45*lam,AB)*mix(1.,.42+.58*clamp(N.z,0.,1.),ar);
 float tex=1.+lon*(mi-.62)*(.34+.14*NT)+fino*.045+barra*.022+nuvem*.022;
 /* no escuro a etiqueta guarda um pouco de luz: a marca se lê fora do luar */
 cor*=(amb+key+AC*4.5*NT*et)*tex;
 cor=cor/(1.+max(cor-.92,0.)*.55);return pow(max(cor,0.),vec3(.4545))+(h2(fc)-.5)/255.;}
`;

export const TELA = `attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,.999,1);}`;

export const PLANO = `${COMUM}varying vec2 v;void main(){vec2 p=vec2(v.x,1.-v.y)*M;
 gl_FragColor=vec4(pano(p,vec3(p,0),vec3(1,0,0),vec3(0,1,0),1.,0.,0.,vec2(0),gl_FragCoord.xy),1.);}`;

/* Só a sombra, por cima do lençol de baixo e do formulário novo. */
export const CHAO = `${COMUM}varying vec2 v;void main(){float s=sombraDaFolha(vec2(v.x,1.-v.y)*M)*mix(.40,.46,NT);
 gl_FragColor=vec4(mix(vec3(.20,.125,.065),vec3(0),NT)*s,s);}`;

export const V_FOLHA = `attribute vec3 P,X,Y;attribute vec2 Q;uniform vec2 M;uniform vec3 OL,L;uniform float LZ;
varying vec3 vP,vX,vY;varying vec2 vQ;
void main(){vP=P;vX=X;vY=Y;vQ=Q;vec2 p=LZ>.5?P.xy-L.xy/L.z*P.z:OL.xy+(P.xy-OL.xy)*OL.z/(OL.z-P.z);
 gl_Position=vec4(p.x/M.x*2.-1.,(1.-p.y/M.y*2.)*(LZ>.5?-1.:1.),-P.z/2000.,1);}`;

export const FOLHA = `${COMUM}varying vec3 vP,vX,vY;varying vec2 vQ;uniform vec3 OL;uniform float LZ;uniform vec4 CT;uniform vec2 D;
void main(){
 /* a bainha: o tecido acaba no canto CT, um dedo para fora da tela */
 vec2 f=(CT.xy-vQ)*CT.zw;float b=min(f.x,f.y);
 if(b<-1.)discard;
 if(LZ>.5){if(vP.z<2.5)discard;gl_FragColor=vec4(clamp(vP.z/400.,0.,1.),0,0,1);return;}
 float vira=dot(normalize(cross(vX,vY)),normalize(vec3(OL.xy-vP.xy,OL.z-vP.z))),lado=vira>0.?1.:-1.,ar=smoothstep(2.,34.,vP.z);
 /* pregas de tensão: saem do canto por onde a folha é puxada */
 vec2 c=vQ-CT.xy;float r=length(c)+40.,an=atan(dot(c,vec2(-D.y,D.x)),-dot(c,D)+50.);
 vec2 t=vec2(-c.y,c.x)/r;float fe=ar*exp(-r/(VH*.75));
 vec2 vi=t*fe*(.34*sin(an*13.+1.+r*.004)+.30*sin(an*27.+r*.007)+.20*sin(an*47.+2.-r*.005));
 vec2 k=vQ/(VH/844.);vi+=ar*(vec2(.8,.6)*.27*cos(k.x*.035+k.y*.027+2.*sin(k.y*.017))+vec2(-.45,.9)*.22*cos(k.y*.052-k.x*.026+2.2*sin(k.x*.015+1.)));
 /* franzido e volta da bainha */
 vec2 bo=f.x<f.y?vec2(CT.z,0):vec2(0,CT.w);float lg=f.x<f.y?vQ.y:vQ.x;
 vi+=bo*(.5*exp(-b*b/14.)-.34*exp(-pow((b-15.)/3.5,2.)))+bo.yx*.16*exp(-b/16.)*sin(lg*.21+sin(lg*.05)*3.);
 float som=sombraDaFolha(vP.xy)*(1.-smoothstep(2.,16.,vP.z));
 vec3 cor=pano(vQ,vP,vX,vY,lado,ar,som,vi,gl_FragCoord.xy);
 vec4 tx=texture2D(TX,vQ/M);
 if(lado>0.)cor=cor*(1.-tx.a)+tx.rgb*(1.-.32*som)*mix(1.,.86,ar);
 else cor*=1.+(NT>.5?dot(tx.rgb,vec3(.33))*.11:-(tx.a-dot(tx.rgb,vec3(.33)))*.05);
 /* na quina da volta o pano já olha para o outro lado: fica na sombra */
 cor*=1.-.5*ar*smoothstep(.34,0.,abs(vira));
 /* a costura da bainha, em duas agulhas, e a beirada mais grossa */
 cor*=1.-ar*(.13*exp(-pow((b-14.)/1.1,2.))+.10*exp(-pow((b-18.5)/1.1,2.))-.05*smoothstep(13.,9.,b));
 float al=smoothstep(-1.,.4,b);gl_FragColor=vec4(cor*al,al);}`;

export const BORRAO = `precision highp float;varying vec2 v;uniform sampler2D TS;uniform vec2 PX;
void main(){vec4 s=texture2D(TS,v)*.18;
 s+=(texture2D(TS,v+PX)+texture2D(TS,v-PX))*.155;s+=(texture2D(TS,v+PX*2.)+texture2D(TS,v-PX*2.))*.12;
 s+=(texture2D(TS,v+PX*3.)+texture2D(TS,v-PX*3.))*.08;s+=(texture2D(TS,v+PX*4.)+texture2D(TS,v-PX*4.))*.055;gl_FragColor=s;}`;
