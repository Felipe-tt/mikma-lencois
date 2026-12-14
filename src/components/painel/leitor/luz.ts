/**
 * Olha a luz da imagem duas vezes por segundo (numa miniatura de 48 x 27)
 * e ajusta a câmera para o QR:
 *
 * - claro demais (etiqueta branca estourada, reflexo no plástico): baixa a
 *   exposição um pouco. Menos luz também quer dizer obturador mais rápido,
 *   e o QR não borra quando o celular mexe;
 * - escuro: volta a exposição ao normal e avisa (a página acende a luz sozinha).
 */
type Faixa = { min: number; max: number; step?: number };

const CLARO = 165;
const NORMAL = 135;
const ESCURO = 55;

export function vigiarLuz(video: HTMLVideoElement, trilha: MediaStreamTrack, aoEscuro: (escuro: boolean) => void) {
  const caps = (trilha.getCapabilities?.() ?? {}) as { exposureCompensation?: Faixa };
  const faixa = caps.exposureCompensation;
  const tela = document.createElement('canvas');
  tela.width = 48; tela.height = 27;
  const ctx = tela.getContext('2d', { willReadFrequently: true });
  let comp = 0;
  let escuro = false;
  let escuroDesde = 0;

  function aplicar(alvo: number) {
    if (!faixa) return;
    const passo = faixa.step || 0.1;
    const v = Math.min(faixa.max, Math.max(faixa.min, Math.round(alvo / passo) * passo));
    if (Math.abs(v - comp) < passo / 2) return;
    comp = v;
    trilha.applyConstraints({ advanced: [{ exposureCompensation: v } as MediaTrackConstraintSet] }).catch(() => undefined);
  }

  const id = setInterval(() => {
    if (!ctx || video.readyState < 2 || document.hidden) return;
    ctx.drawImage(video, 0, 0, 48, 27);
    const d = ctx.getImageData(0, 0, 48, 27).data;
    let soma = 0, estouro = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      soma += l;
      if (l > 245) estouro++;
    }
    const n = d.length / 4;
    const media = soma / n;
    if (media > CLARO || estouro / n > 0.06) aplicar(Math.max(-1, comp - 0.34));
    else if (media < NORMAL && comp < 0) aplicar(Math.min(0, comp + 0.34));
    const agora = performance.now();
    const ficouEscuro = media < ESCURO;
    if (ficouEscuro && !escuro) {
      escuroDesde ||= agora;
      if (agora - escuroDesde > 1500) { escuro = true; aoEscuro(true); }
    } else if (!ficouEscuro) {
      escuroDesde = 0;
      if (escuro && media > ESCURO + 25) { escuro = false; aoEscuro(false); }
    }
  }, 500);

  return () => clearInterval(id);
}
