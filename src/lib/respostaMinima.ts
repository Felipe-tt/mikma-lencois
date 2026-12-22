/**
 * Espera até `ms` desde `started` (Date.now() do começo). Para respostas
 * que não podem virar oráculo pelo tempo: o "sim" e o "não" saem juntos.
 */
export async function esperarRespostaMinima(started: number, ms: number): Promise<void> {
  const wait = ms - (Date.now() - started);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
}
