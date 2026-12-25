/**
 * Som curto do leitor de etiquetas: agudo quando a peça foi aceita, grave
 * duplo quando há problema. Com a vibração, dá para bipar sem olhar a tela.
 * Só funciona depois de um toque na página (regra dos navegadores); sem
 * isso, fica só a vibração.
 */
let ctx: AudioContext | null = null;
/** Fim do último bipe (relógio do áudio): vários de uma vez saem em fila, não por cima. */
let livreEm = 0;
let vibrouEm = 0;

function tom(freq: number, inicio: number, dur: number) {
  const c = ctx!;
  const osc = c.createOscillator();
  const vol = c.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  vol.gain.setValueAtTime(0.0001, c.currentTime + inicio);
  vol.gain.exponentialRampToValueAtTime(0.15, c.currentTime + inicio + 0.01);
  vol.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + inicio + dur);
  osc.connect(vol).connect(c.destination);
  osc.start(c.currentTime + inicio);
  osc.stop(c.currentTime + inicio + dur + 0.02);
}

export function bipe(tipo: 'ok' | 'erro'): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    // Leitura de várias etiquetas no mesmo quadro: um bipe atrás do outro.
    const atraso = Math.max(0, livreEm - ctx.currentTime);
    if (tipo === 'ok') {
      tom(1760, atraso, 0.07);
      livreEm = ctx.currentTime + atraso + 0.1;
    } else {
      tom(330, atraso, 0.14);
      tom(330, atraso + 0.2, 0.14);
      livreEm = ctx.currentTime + atraso + 0.38;
    }
  } catch {
    /* sem som no aparelho: fica a vibração */
  }
  // Uma vibração nova corta a anterior: em rajada, vale a primeira (ou um erro).
  const agora = performance.now();
  if (tipo === 'erro' || agora - vibrouEm > 250) {
    vibrouEm = agora;
    navigator.vibrate?.(tipo === 'ok' ? 40 : [90, 60, 90]);
  }
}
