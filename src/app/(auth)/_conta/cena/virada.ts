/**
 * A folha de cima virando: um canto de baixo levanta, o pano enrola numa
 * curva redonda e pesada e a folha sai (ou volta e se deita). O tecido não
 * estica: em cada faixa ao longo da direção do puxão ele é uma linha de
 * comprimento fixo que dobra; as faixas da ponta vêm um pouco atrasadas.
 */
const { abs, cos, exp, max, min, PI, sin } = Math;
/** Nós ao longo do puxão e faixas na largura. */
const NOS = 84;
const FAIXAS = 38;
/** Números por ponto: lugar, eixos x e y do tecido (3 cada) e o ponto do tecido (2). */
export const NUMEROS = 11;

export interface Folha {
  pontos: Float32Array;
  cantos: Uint16Array;
  /** O canto da folha e para que lado ela acaba em x e y. */
  canto: readonly [number, number, number, number];
  /** Direção do puxão, do lado oposto até o canto. */
  direcao: readonly [number, number];
}

const suave = (t: number) => {
  const v = min(1, max(0, t));
  return v * v * (3 - 2 * v);
};

/** Quanto da folha já levantou (0 a 1): sai devagar, corre e termina sem freada seca. */
export const andamento = (t: number) => 0.55 * suave(t) + 0.45 * min(1, max(0, t)) ** 1.45;

/**
 * O ângulo do pano a `s` px de onde ele sai da cama, com a curva de `volta`
 * px: sobe, passa do ponto (o peso faz a barriga) e se deita de volta.
 */
function angulo(s: number, volta: number, onda: number) {
  const x = s / volta;
  return PI * suave(x) + 0.5 * exp(-(((x - 1.45) / 0.42) ** 2)) + onda * suave((x - 1.1) / 1.2);
}

export function criarFolha(area: { W: number; topo: number; pe: number; largo: boolean }) {
  const { W, topo, pe, largo } = area;
  const sobra = 16;
  // No computador o formulário está à esquerda: a folha sai pelo canto dele.
  const canto = [largo ? -sobra : W + sobra, pe + sobra, largo ? -1 : 1, 1] as const;
  const d = largo ? ([-0.62, 0.785] as const) : ([0.44, 0.898] as const);
  const n = [-d[1], d[0]] as const;
  const cantos = [
    [0, topo],
    [W, topo],
    [0, pe],
    [W, pe],
  ].map(([x, y]) => [x - canto[0], y - canto[1]]);
  const longo = max(...cantos.map(([x, y]) => -(x * d[0] + y * d[1]))) + 20;
  const us = cantos.map(([x, y]) => x * n[0] + y * n[1]);
  const [u0, u1] = [min(...us) - 30, max(...us) + 30];
  const M = largo ? 1.55 : 1;
  const ds = longo / NOS;
  const du = (u1 - u0) / FAIXAS;
  const por = FAIXAS + 1;
  const pontos = new Float32Array((NOS + 1) * por * NUMEROS);
  const indices: number[] = [];
  // Do lado que continua deitado para o canto: o que vai por cima é desenhado depois.
  for (let i = 0; i < NOS; i++) {
    for (let j = 0; j < FAIXAS; j++) {
      const a = i * por + j;
      indices.push(a, a + por, a + 1, a + 1, a + por, a + por + 1);
    }
  }
  const lugar = new Float64Array((NOS + 1) * por * 3);

  /** Os gomos do pano solto: nascem no canto puxado e se abrem, cada um de um tamanho. */
  const gomos = (u: number, s: number, t: number) => {
    const g = u / (M * (1 + s / (900 * M)));
    return (
      0.55 * sin(g * 0.034 + 0.9 + t * 2) +
      0.32 * sin(g * 0.061 - s * 0.004 + 2.2) +
      0.2 * sin(g * 0.019 + s * 0.009 - t * 4)
    );
  };

  function faixa(j: number, solto: number, t: number) {
    const u = u0 + j * du;
    // O canto puxa a folha; quem está longe dele vem atrás, e a dobra ondula.
    const longe = abs(u) / max(abs(u0), abs(u1));
    const corre = min(1, solto / (160 * M));
    const levantou = solto - corre * M * (58 * longe * longe + 13 * sin(u * 0.0125 + 0.6 + t * 4));
    const volta = PI * M * (46 + 30 * suave(t * 1.8) + 9 * sin(u * 0.0105 + 1 + t * 3));
    const vento = 0.12 + 0.16 * sin(PI * min(1, t));
    let [x, z] = [0, 0];
    for (let i = 0; i <= NOS; i++) {
      const falta = longo - i * ds;
      const s = levantou - falta;
      const o = (i * por + j) * 3;
      let anda = -falta;
      let ala = 0;
      let alto = 0;
      if (s > 0) {
        // Quatro passos por nó: a curva é mais apertada que a grade.
        const de = max(0, s - ds);
        const q = (s - de) / 4;
        for (let k = 0; k < 4; k++) {
          const m = de + (k + 0.5) * q;
          const a = angulo(m, volta, vento * sin((m * 0.0135) / M - t * 9 + u * 0.007));
          x += cos(a) * q;
          z = max(z + sin(a) * q, 0);
        }
        // Solto, o pano faz gomos; a beirada balança e fica para trás.
        const livre = suave((s - volta * 0.55) / (volta * 1.6));
        const g = gomos(u, s, t);
        anda = x - levantou + M * livre * (9 * g + 11 * sin(u * 0.021 + t * 7));
        ala = M * livre * (12 * sin((s * 0.011) / M + t * 6) + 6 * sin(u * 0.03 + s * 0.01));
        alto = z + M * (livre * (10 + 27 * (g + 0.6)) + 5 * suave(s / volta) * (1 + g));
      }
      lugar[o] = canto[0] + d[0] * anda + n[0] * (u + ala);
      lugar[o + 1] = canto[1] + d[1] * anda + n[1] * (u + ala);
      lugar[o + 2] = max(0, alto);
    }
  }

  const eixo = (a: number, b: number, passo: number, c: number) => (lugar[b * 3 + c] - lugar[a * 3 + c]) / passo;

  const folha: Folha = { pontos, cantos: new Uint16Array(indices), canto, direcao: d };
  return {
    folha,
    /** Põe a folha no momento t (0 deitada, 1 fora da tela). */
    mover(t: number) {
      // O canto está para fora da tela: o primeiro palmo sobe já no toque.
      const solto = 70 * M * suave(t * 7) + andamento(t) * (longo + 30 * M);
      for (let j = 0; j < por; j++) faixa(j, solto, t);
      for (let i = 0, o = 0; i <= NOS; i++) {
        for (let j = 0; j < por; j++, o += NUMEROS) {
          const k = i * por + j;
          const [a, b] = [max(0, i - 1), min(NOS, i + 1)];
          const [e, f] = [max(0, j - 1), min(FAIXAS, j + 1)];
          for (let c = 0; c < 3; c++) {
            const s = eixo(a * por + j, b * por + j, (b - a) * ds, c);
            const u = eixo(i * por + e, i * por + f, (f - e) * du, c);
            pontos[o + c] = lugar[k * 3 + c];
            pontos[o + 3 + c] = d[0] * s + n[0] * u;
            pontos[o + 6 + c] = d[1] * s + n[1] * u;
          }
          const [falta, u] = [longo - i * ds, u0 + j * du];
          pontos[o + 9] = canto[0] - d[0] * falta + n[0] * u;
          pontos[o + 10] = canto[1] - d[1] * falta + n[1] * u;
        }
      }
      return folha;
    },
  };
}
