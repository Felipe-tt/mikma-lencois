// Log informativo do servidor (resultado de cron, webhook recebido, envio
// de push). Fica num lugar só para o no-console valer no resto do código:
// erro e aviso seguem com console.error e console.warn.

export function logInfo(...args: unknown[]): void {
  // eslint-disable-next-line no-console -- único ponto de saída do log informativo
  console.log(...args);
}
