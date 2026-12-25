/**
 * O leitor se ajusta ao celular. Celular fraco com a câmera em 4K e o
 * leitor lendo sem parar fica com a imagem travando: a câmera, o envio de
 * cada quadro para a GPU e o leitor disputam os mesmos núcleos e a mesma
 * memória que desenham a tela. Por isso:
 *
 * - a primeira pista vem do aparelho (núcleos e memória que o navegador
 *   informa) e escolhe o nível: fraco, médio ou forte;
 * - cada nível tem a sua resolução de câmera (nunca 4K), quantas leituras
 *   por segundo no máximo e que parte do tempo o leitor pode ocupar;
 * - depois, o tempo de cada leitura manda (Orcamento): se ela demora, a
 *   próxima espera mais; se continua lenta, a câmera desce um degrau.
 */
export type Nivel = 'fraco' | 'medio' | 'forte';

export interface Perfil {
  nivel: Nivel;
  /** Resolução pedida à câmera (4:3, o formato do sensor). */
  camera: { w: number; h: number };
  /** Leitores do aparelho em paralelo, no máximo (o motor prova se o segundo ajuda). */
  leitores: number;
  /** Parte do tempo que cada leitor pode ficar ocupado (0 a 1): o resto fica para a câmera e a tela. */
  ocupacao: number;
  /** Leituras por segundo no máximo. */
  maxPorS: number;
  /** De quanto em quanto tempo a GPU refaz o mapa de onde há cara de QR. */
  mapaMs: number;
  /** Densidade máxima do desenho por cima da câmera. */
  dpr: number;
  /** Quadros por segundo do desenho por cima da câmera. */
  fpsCena: number;
}

/** Degraus de resolução da câmera, do maior ao menor. */
export const DEGRAUS: ReadonlyArray<{ w: number; h: number }> = [
  { w: 1920, h: 1440 },
  { w: 1280, h: 960 },
  { w: 960, h: 720 },
];

const PERFIS: Record<Nivel, Omit<Perfil, 'nivel'>> = {
  forte: { camera: DEGRAUS[0], leitores: 2, ocupacao: 0.9, maxPorS: 40, mapaMs: 120, dpr: 2, fpsCena: 60 },
  medio: { camera: DEGRAUS[1], leitores: 2, ocupacao: 0.6, maxPorS: 16, mapaMs: 180, dpr: 2, fpsCena: 60 },
  fraco: { camera: DEGRAUS[2], leitores: 1, ocupacao: 0.4, maxPorS: 8, mapaMs: 300, dpr: 1.5, fpsCena: 30 },
};

export interface Pistas {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

/**
 * Nível pela memória (GB, o Chrome arredonda e para em 8) e pelos núcleos.
 * Celular barato também tem 8 núcleos, então a memória pesa mais. Sem
 * pista nenhuma (iPhone, Firefox), fica no médio.
 */
export function nivelDoAparelho(p: Pistas = typeof navigator !== 'undefined' ? (navigator as Pistas) : {}): Nivel {
  const nucleos = p.hardwareConcurrency;
  const memoria = p.deviceMemory;
  if ((memoria !== undefined && memoria <= 2) || (nucleos !== undefined && nucleos <= 4)) return 'fraco';
  if (memoria === undefined || memoria <= 4) return 'medio';
  return 'forte';
}

export function perfilDo(nivel: Nivel): Perfil {
  return { nivel, ...PERFIS[nivel] };
}

/** Próximo degrau de resolução abaixo do quadro atual (null: já está no menor). */
export function degrauAbaixo(w: number, h: number): { w: number; h: number } | null {
  const maior = Math.max(w, h);
  return DEGRAUS.find(d => d.w < maior - 8) ?? null;
}

/**
 * Quanto esperar entre uma leitura e a próxima. Guarda a média do tempo de
 * cada leitura e espera o bastante para (1) não passar de `maxPorS` e (2)
 * o leitor não ocupar mais que `ocupacao` do tempo. Leitura lenta espaça a
 * próxima sozinha; leitura rápida quase não espera.
 */
export class Orcamento {
  private media = 0;
  constructor(
    private ocupacao: number,
    private maxPorS: number,
  ) {}

  registrar(ms: number) {
    if (!(ms >= 0)) return;
    this.media = this.media ? this.media * 0.8 + ms * 0.2 : ms;
  }

  get mediaMs() {
    return this.media;
  }

  /** Espera (ms) depois de uma leitura que levou `ms`; `paralelos`: leitores lendo juntos (dividem o `maxPorS`). */
  espera(ms: number, paralelos = 1): number {
    const porTaxa = (paralelos * 1000) / this.maxPorS - ms;
    const porOcupacao = this.ocupacao >= 1 ? 0 : Math.max(ms, this.media) * (1 / this.ocupacao - 1);
    return Math.max(0, Math.round(Math.max(porTaxa, porOcupacao)));
  }
}

export const dormir = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
