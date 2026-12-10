/**
 * Som curto do leitor de etiquetas: agudo quando a peça foi aceita, grave
 * duplo quando há problema. Com a vibração, dá para bipar sem olhar a tela.
 * Só funciona depois de um toque na página (regra dos navegadores); sem
 * isso, fica só a vibração.
 */
let ctx: AudioContext | null = null;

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
    if (tipo === 'ok') tom(1760, 0, 0.09);
    else { tom(330, 0, 0.14); tom(330, 0.2, 0.14); }
  } catch { /* sem som no aparelho: fica a vibração */ }
  navigator.vibrate?.(tipo === 'ok' ? 40 : [90, 60, 90]);
}
