import { economiza, fraco } from './aparelho.client';
import { ceuEm, nomeDoCeu } from './ceu';
import { cobrir, espera, naTela } from './lencol.client';
import { lugarDeAgora } from './lugar.client';
import { proximoVento } from './saida.client';

/**
 * Da loja para as telas de conta: o contrário da saída. O vento traz o
 * lençol por cima da loja, a página troca por baixo dele e o que vai escrito
 * se tece no pano. Celular fraco ou menos movimento: a página troca na hora.
 */
/** Até quando esperar o desenho do lençol; sem ele, vai sem transição. */
const DESENHO = 500;
/** Rota que não chega: o lençol vai embora e a loja continua lá. */
const DESISTE = 5000;
/** Cena que demora: o formulário aparece sem os fios. */
const CENA = 2500;

const pode = () => !economiza() && !fraco() && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Quando o auth.css põe a marca ao lado do formulário. */
const DE_LADO =
  '(min-width: 1100px), (min-width: 900px) and (min-aspect-ratio: 7 / 6), (min-width: 600px) and (max-height: 520px)';

/** O mesmo quadro parado que o auth.css escolhe para a hora e o tamanho da tela. */
function endereco() {
  const ceu = nomeDoCeu(ceuEm(Date.now(), lugarDeAgora()));
  const nome = document.documentElement.classList.contains('dark') ? 'noite' : ceu;
  const forma = matchMedia(DE_LADO).matches ? 'paisagem' : 'retrato';
  return `/brand/entrar/parado-${forma}-${nome}.webp`;
}

const desenhos = new Map<string, Promise<HTMLImageElement | null>>();
/** Baixa o lençol de agora, uma vez. */
export function preparar() {
  if (!pode()) return Promise.resolve(null);
  const src = endereco();
  const pronto = desenhos.get(src);
  if (pronto) return pronto;
  const img = new Image();
  img.src = src;
  const vem = img.decode().then(
    () => img,
    () => {
      desenhos.delete(src);
      return null;
    },
  );
  desenhos.set(src, vem);
  return vem;
}
/** Quem está para clicar: adianta também a cena. */
export function adiantar() {
  if (!pode()) return;
  void preparar();
  void import('@/app/(auth)/_conta/cena/cena').catch(() => {});
}

function esticado(img: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = Math.round(Math.min(innerWidth * Math.min(devicePixelRatio || 1, 2), 2200));
  c.height = Math.round((c.width * innerHeight) / innerWidth);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

let entrando = false;

/** Vai para uma tela de conta com o lençol. navegar devolve false se desistiu de ir. */
export async function entrarCom(navegar: () => void | false) {
  if (entrando) return;
  if (!pode() || naTela() || document.querySelector('[data-lencol]')) return void navegar();
  entrando = true;
  try {
    adiantar();
    const img = await Promise.race([preparar(), espera(DESENHO).then(() => null)]);
    if (!img) return void navegar();
    const lencol = cobrir(esticado(img), false);
    const cena = proximoVento();
    await lencol.trazer();
    if (navegar() === false) return await lencol.puxar();
    const ate = Date.now() + DESISTE;
    while (!naTela() && Date.now() < ate) await espera(24);
    if (!naTela()) return await lencol.puxar();
    (await Promise.race([cena, espera(CENA)]))?.tecer();
    await lencol.sumir();
  } finally {
    entrando = false;
  }
}
