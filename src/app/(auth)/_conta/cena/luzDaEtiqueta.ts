import { naJanela, sobreAEtiqueta, type Janela, type Luz } from './luz';
import type { MedidasDaCena } from './medidas';

/** Uma conta a cada tantos px: a borda da luz é macia, o navegador amplia sem aparecer. */
const CASA = 6;

/**
 * A luz da janela sobre a etiqueta e tudo o que está bordado nela: uma
 * película pequena que multiplica as cores, com a mesma janela do lençol.
 */
export function criarLuzDaEtiqueta(canvas: HTMLCanvasElement, luz: Luz) {
  const x = canvas.getContext('2d')!;
  const cores = Array.from({ length: 65 }, (_, i) => sobreAEtiqueta(luz, i / 64));
  let folha: ImageData | null = null;
  return (E: MedidasDaCena, janela: Janela) => {
    const w = Math.ceil(E.etiqueta.w / CASA) + 1;
    const h = Math.ceil(E.etiqueta.h / CASA) + 1;
    if (folha?.width !== w || folha.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w * CASA}px`;
      canvas.style.height = `${h * CASA}px`;
      folha = x.createImageData(w, h);
    }
    for (let k = 0; k < w * h; k++) {
      const p = E.naEtiqueta(((k % w) + 0.5) * CASA, (Math.floor(k / w) + 0.5) * CASA);
      const [r, g, b] = cores[Math.round(naJanela(janela, E.V, p.x, p.y) * 64)];
      folha.data.set([r, g, b, 255], k * 4);
    }
    x.putImageData(folha, 0, 0);
  };
}
