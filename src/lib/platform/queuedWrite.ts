/**
 * Gravação do painel com sinal ruim. O Firestore aplica na tela na hora,
 * guarda na fila do aparelho e só responde quando o servidor confirma: sem
 * sinal, o botão ficava ocupado sem fim, a pessoa achava que falhou e fazia
 * de novo (venda baixada em dobro). Passado o prazo, solta a tela com
 * "guardado neste aparelho". O erro de verdade continua subindo.
 */
export const QUEUED_TEXT =
  'Sem sinal agora. Ficou guardado neste aparelho: não repita, e deixe o painel aberto até a internet voltar.';

export function savedOrQueued(write: Promise<unknown>, waitMs = 8_000): Promise<'saved' | 'queued'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<'queued'>(resolve => {
    timer = setTimeout(() => resolve('queued'), navigator.onLine === false ? 500 : waitMs);
  });
  return Promise.race([write.then(() => 'saved' as const), wait]).finally(() => clearTimeout(timer));
}
