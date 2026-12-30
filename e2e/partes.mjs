/**
 * Divide os testes ponta a ponta entre várias máquinas, para rodarem ao mesmo
 * tempo no GitHub (deploy.yml). São os mesmos testes: cada um cai em
 * exatamente uma parte, e a conta é conferida aqui.
 *
 *   E2E_PARTE=3/8 npm run e2e     (só a parte 3 de 8)
 *
 * Um arquivo fica inteiro numa parte, na ordem de sempre. Os dois mais longos
 * (SOLTOS) são divididos teste a teste. O `--shard` do Playwright divide pela
 * quantidade, não pelo tempo: uma parte levava o triplo da outra.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Arquivos em que nenhum teste depende do anterior. */
const SOLTOS = new Set(['acessibilidade.spec.ts', 'correios.spec.ts']);

/** Teste fora do tempos.json (rápido ou novo). */
const PADRAO = 2;

/** "arquivo › título", sem a linha: mudar o arquivo de lugar não perde o tempo. */
export const nomeDe = linha => linha.replace(/^([^:]+):\d+:\d+ › /, '$1 › ');

/**
 * Separa as linhas de `playwright test --list` em `total` listas de tempo parecido.
 * @param {string[]} linhas
 * @param {number} total
 * @param {Record<string, number>} tempos segundos por teste (ver nomeDe)
 * @returns {Array<{ linhas: string[], tempo: number }>}
 */
export function dividir(linhas, total, tempos) {
  const blocos = new Map();
  for (const linha of linhas) {
    const arquivo = linha.slice(0, linha.indexOf(':'));
    const chave = SOLTOS.has(arquivo) ? linha : arquivo;
    const bloco = blocos.get(chave) ?? { linhas: [], tempo: 0 };
    bloco.linhas.push(linha);
    bloco.tempo += tempos[nomeDe(linha)] ?? PADRAO;
    blocos.set(chave, bloco);
  }
  const partes = Array.from({ length: total }, () => ({ linhas: [], tempo: 0 }));
  // Do mais longo para o mais curto, sempre na parte mais vazia.
  for (const bloco of [...blocos.values()].sort((a, b) => b.tempo - a.tempo)) {
    const parte = partes.reduce((menor, p) => (p.tempo < menor.tempo ? p : menor));
    parte.linhas.push(...bloco.linhas);
    parte.tempo += bloco.tempo;
  }
  const divididas = partes.flatMap(p => p.linhas);
  if (divididas.length !== linhas.length || new Set(divididas).size !== new Set(linhas).size) {
    throw new Error(`Divisão dos testes: ${divididas.length} de ${linhas.length}`);
  }
  return partes;
}

/** Linhas dos testes da parte pedida ("3/8"). */
export function testesDaParte(parte, env) {
  const [, atual, total] = /^(\d+)\/(\d+)$/.exec(parte) ?? [];
  if (!atual || +atual < 1 || +atual > +total) throw new Error(`E2E_PARTE inválida: ${parte}`);
  const r = spawnSync('npx', ['playwright', 'test', '-c', 'e2e/playwright.config.ts', '--list', '--reporter=list'], {
    encoding: 'utf8',
    env,
  });
  const linhas = r.stdout.split('\n').flatMap(l => (/^ {2}\S+\.spec\.ts:\d+:\d+ › /.test(l) ? [l.trim()] : []));
  const esperado = Number(/^Total: (\d+) tests?/m.exec(r.stdout)?.[1]);
  if (r.status !== 0 || !linhas.length || linhas.length !== esperado) {
    throw new Error(`Lista dos testes incompleta: ${linhas.length} de ${esperado}\n${r.stderr}`);
  }
  const tempos = JSON.parse(readFileSync(new URL('./tempos.json', import.meta.url), 'utf8'));
  const { linhas: minhas, tempo } = dividir(linhas, +total, tempos)[+atual - 1];
  console.log(`Parte ${parte}: ${minhas.length} de ${linhas.length} testes, cerca de ${Math.round(tempo)} s`);
  return minhas;
}
