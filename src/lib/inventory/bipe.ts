/**
 * Som curto do leitor de etiquetas: agudo quando a peça foi aceita, grave
 * duplo quando há problema. Com a vibração, dá para bipar sem olhar a tela.
 * Só funciona depois de um toque na página (regra dos navegadores); sem
 * isso, fica só a vibração.
 */
let ctx: AudioContext | null = null;
/** Fim do último bipe (relógio do áudio): vários de uma vez saem em fila, não por cima. */
let freeAt = 0;
let vibratedAt = 0;

function tone(freq: number, start: number, dur: number) {
  const c = ctx!;
  const osc = c.createOscillator();
  const vol = c.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  vol.gain.setValueAtTime(0.0001, c.currentTime + start);
  vol.gain.exponentialRampToValueAtTime(0.15, c.currentTime + start + 0.01);
  vol.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(vol).connect(c.destination);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.02);
}

export function beep(kind: 'ok' | 'erro'): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    // Leitura de várias etiquetas no mesmo quadro: um bipe atrás do outro.
    const delay = Math.max(0, freeAt - ctx.currentTime);
    if (kind === 'ok') {
      tone(1760, delay, 0.07);
      freeAt = ctx.currentTime + delay + 0.1;
    } else {
      tone(330, delay, 0.14);
      tone(330, delay + 0.2, 0.14);
      freeAt = ctx.currentTime + delay + 0.38;
    }
  } catch {
    /* sem som no aparelho: fica a vibração */
  }
  // Uma vibração nova corta a anterior: em rajada, vale a primeira (ou um erro).
  const now = performance.now();
  if (kind === 'erro' || now - vibratedAt > 250) {
    vibratedAt = now;
    navigator.vibrate?.(kind === 'ok' ? 40 : [90, 60, 90]);
  }
}
