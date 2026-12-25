/**
 * Olha a luz da imagem duas vezes por segundo (numa miniatura de 48 x 27)
 * e ajusta a câmera para o QR:
 *
 * - claro demais (etiqueta branca estourada, reflexo no plástico): baixa a
 *   exposição um pouco. Menos luz também quer dizer obturador mais rápido,
 *   e o QR não borra quando o celular mexe;
 * - escuro: volta a exposição ao normal e avisa (a página acende a luz sozinha).
 *
 * A miniatura sai do createImageBitmap, que reduz o quadro fora da thread
 * da página. Desenhar o <video> direto num canvas de leitura obrigava a
 * página a copiar o quadro inteiro da GPU, e no celular fraco a imagem
 * engasgava duas vezes por segundo.
 */
interface ExposureRange {
  min: number;
  max: number;
  step?: number;
}

const BRIGHT = 165;
const NORMAL = 135;
const DARK = 55;

export function watchLight(video: HTMLVideoElement, track: MediaStreamTrack, onDark: (isDark: boolean) => void) {
  const caps = (track.getCapabilities?.() ?? {}) as { exposureCompensation?: ExposureRange };
  const range = caps.exposureCompensation;
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 27;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let comp = 0;
  let reading = false;
  let thumbnail = typeof createImageBitmap === 'function';
  let dark = false;
  let darkSince = 0;

  function apply(target: number) {
    if (!range) return;
    const step = range.step || 0.1;
    const v = Math.min(range.max, Math.max(range.min, Math.round(target / step) * step));
    if (Math.abs(v - comp) < step / 2) return;
    comp = v;
    track
      .applyConstraints({ advanced: [{ exposureCompensation: v } as MediaTrackConstraintSet] })
      .catch(() => undefined);
  }

  async function draw(c: CanvasRenderingContext2D) {
    if (thumbnail) {
      try {
        const bmp = await createImageBitmap(video, { resizeWidth: 48, resizeHeight: 27, resizeQuality: 'low' });
        // Navegador que ignora o tamanho pedido: a cópia seria do quadro inteiro.
        if (bmp.width !== 48) thumbnail = false;
        c.drawImage(bmp, 0, 0, 48, 27);
        bmp.close();
        return;
      } catch {
        thumbnail = false;
      }
    }
    c.drawImage(video, 0, 0, 48, 27);
  }

  const id = setInterval(async () => {
    if (!ctx || reading || video.readyState < 2 || document.hidden) return;
    reading = true;
    try {
      await draw(ctx);
    } finally {
      reading = false;
    }
    const d = ctx.getImageData(0, 0, 48, 27).data;
    let sum = 0,
      clipped = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      sum += l;
      if (l > 245) clipped++;
    }
    const n = d.length / 4;
    const media = sum / n;
    if (media > BRIGHT || clipped / n > 0.06) apply(Math.max(-1, comp - 0.34));
    else if (media < NORMAL && comp < 0) apply(Math.min(0, comp + 0.34));
    const now = performance.now();
    const becameDark = media < DARK;
    if (becameDark && !dark) {
      darkSince ||= now;
      if (now - darkSince > 1500) {
        dark = true;
        onDark(true);
      }
    } else if (!becameDark) {
      darkSince = 0;
      if (dark && media > DARK + 25) {
        dark = false;
        onDark(false);
      }
    }
  }, 500);

  return () => clearInterval(id);
}
