/**
 * O céu das telas de conta: onde o sol está agora, visto de onde a pessoa
 * está. Conta astronômica de baixa precisão (erro de centésimos de grau):
 * leva em conta o dia do ano, a hora e o lugar, então no inverno do Sul
 * escurece mais cedo que no verão, e mais cedo no Recife que em Manaus.
 */
export interface Lugar {
  lat: number;
  lon: number;
}
export interface Ceu {
  /** Altura do sol em graus: 0 no horizonte, negativa depois que ele se põe. */
  altura: number;
  /** Antes do meio-dia solar. */
  subindo: boolean;
}
export type NomeDoCeu = 'noite' | 'azul' | 'crepusculo' | 'amanhecer' | 'dia' | 'tarde' | 'entardecer';

const { sin, cos, asin, atan2, PI } = Math;
const RAD = PI / 180;

export function ceuEm(ms: number, { lat, lon }: Lugar): Ceu {
  const d = ms / 864e5 - 10957.5; // dias desde o meio-dia de 1/1/2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const l = (280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g)) * RAD;
  const e = 23.437 * RAD;
  const dec = asin(sin(e) * sin(l));
  const h = (280.46062 + 360.98564737 * d + lon) * RAD - atan2(cos(e) * sin(l), cos(l));
  return {
    altura: asin(sin(lat * RAD) * sin(dec) + cos(lat * RAD) * cos(dec) * cos(h)) / RAD,
    subindo: sin(h) < 0,
  };
}

export function nomeDoCeu({ altura: a, subindo }: Ceu): NomeDoCeu {
  if (a < -11) return 'noite';
  if (a < -5) return 'azul';
  if (a < 0.5) return 'crepusculo';
  if (a < 12) return subindo ? 'amanhecer' : 'entardecer';
  return subindo || a >= 40 ? 'dia' : 'tarde';
}
/** O sol já foi embora: letras claras sobre o lençol escuro. */
export const ehNoite = (nome: string | undefined) => nome === 'noite' || nome === 'azul';

/** Guardado só nesta aba, para a próxima tela já nascer com o céu certo: "lat,lon". */
export const CHAVE_DO_LUGAR = 'mikma-ceu';

/**
 * A mesma conta para o <head>, antes da primeira pintura (conferida no
 * teste). Sem o lugar guardado, usa o fuso do aparelho e a latitude de São Paulo.
 */
export const SCRIPT_CEU = `(function(){try{var M=Math,s=M.sin,c=M.cos,R=M.PI/180,n=new Date(),p=null;try{p=sessionStorage.getItem('${CHAVE_DO_LUGAR}')}catch(e){}p=p?p.split(',').map(Number):[-23.5,-n.getTimezoneOffset()/4];var d=n.getTime()/864e5-10957.5,g=(357.529+.98560028*d)*R,l=(280.459+.98564736*d+1.915*s(g)+.02*s(2*g))*R,e=23.437*R,k=M.asin(s(e)*s(l)),h=(280.46062+360.98564737*d+p[1])*R-M.atan2(c(e)*s(l),c(l)),a=M.asin(s(p[0]*R)*s(k)+c(p[0]*R)*c(k)*c(h))/R,u=s(h)<0;document.documentElement.dataset.ceu=a<-11?'noite':a<-5?'azul':a<.5?'crepusculo':a<12?u?'amanhecer':'entardecer':u||a>=40?'dia':'tarde'}catch(e){}})();`;
