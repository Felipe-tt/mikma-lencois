/** As molas da cena: cada valor persegue o alvo com um pouco de inércia. */
interface Mola {
  v: number;
  alvo: number;
  vel: number;
  k: number;
  c: number;
}
const mola = (v: number, k: number, c: number): Mola => ({ v, alvo: v, vel: 0, k, c });

export type Molas = ReturnType<typeof criarMolas>;

export function criarMolas(calma: boolean) {
  const M = {
    folga: mola(0, 150, 11), // linha frouxa (erro)
    amp: mola(1, 60, 15), // quanto o lençol está amarrotado
    tensao: mola(0, 120, 14),
    dedoF: mola(0, 170, 24),
    dedoX: mola(0, 260, 30),
    dedoY: mola(0, 260, 30),
    agX: mola(0, 420, 38),
    agY: mola(0, 420, 38),
    agA: mola(0, 260, 30),
    agOp: mola(1, 120, 22),
  };
  /** Um quadro. Devolve se a mola ainda anda. */
  function andar(m: Mola, dt: number) {
    const assenta = () => {
      m.v = m.alvo;
      m.vel = 0;
      return false;
    };
    if (calma) return assenta();
    for (let i = 0; i < 2; i++) {
      m.vel += ((m.alvo - m.v) * m.k - m.vel * m.c) * (dt / 2);
      m.v += m.vel * (dt / 2);
    }
    const perto = 0.002 * Math.max(1, Math.abs(m.alvo) * 0.05);
    return Math.abs(m.alvo - m.v) < perto && Math.abs(m.vel) < 0.02 ? assenta() : true;
  }
  return {
    ...M,
    andar(dt: number) {
      const antes = [M.amp.v, M.tensao.v];
      const vivas = Object.values(M).map(m => andar(m, dt));
      const mao = (vivas[3] || vivas[4] || vivas[5]) && (M.dedoF.v > 0.004 || M.dedoF.vel !== 0);
      return { vivo: vivas.some(Boolean), pano: mao || antes[0] !== M.amp.v || antes[1] !== M.tensao.v };
    },
    /** A agulha ainda não chegou onde foi mandada neste quadro. */
    agulhaLonge: () => Math.abs(M.agX.alvo - M.agX.v) + Math.abs(M.agY.alvo - M.agY.v) > 0.5,
    /** A mão foi para (x, y), com força `f`. */
    dedo(x: number, y: number, f: number) {
      if (M.dedoF.v < 0.03) {
        M.dedoX.v = x;
        M.dedoY.v = y;
      }
      M.dedoX.alvo = x;
      M.dedoY.alvo = y;
      M.dedoF.alvo = f;
    },
  };
}
