/**
 * O vento nos galhos. Sozinho ele anda a 30 quadros por segundo e para depois
 * de um tempo sem ninguém mexer na tela: poupa a bateria do celular.
 */
export const QUADRO_DO_VENTO = 30;
const DURA = 40_000;

export function criarVento(acorda: () => void, signal: AbortSignal) {
  let ultima = performance.now();
  let hora = 0;
  const mexeu = () => {
    ultima = performance.now();
  };
  for (const tipo of ['pointermove', 'pointerdown', 'keydown', 'scroll']) {
    window.addEventListener(
      tipo,
      () => {
        mexeu();
        acorda();
      },
      { signal, passive: true },
    );
  }
  return {
    mexeu,
    sopra: (agora: number) => agora - ultima < DURA,
    /** Anda o relógio do vento e devolve a hora dele, em segundos. */
    anda: (ms: number) => (hora += ms / 1000),
  };
}
