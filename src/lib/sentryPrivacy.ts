// O que o Sentry pode coletar além do erro em si (stack trace e contexto):
// nada. A partir do Sentry 11 o padrão é coletar cabeçalhos, cookies, corpo
// das requisições, query string e usuário, que aqui podem ter dados de
// pagamento, endereço e CPF. Antes era o sendDefaultPii: false.
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
};

/**
 * Resposta de um parceiro (ex.: pagamento) anexada a um alerta do Sentry.
 * Só a de erro, que diz o motivo da recusa: a de sucesso traz os dados do
 * cliente. E mesmo a de erro pode repetir o que mandamos, então e-mail e
 * números longos (CPF, CNPJ, telefone) saem trocados.
 */
export function providerErrorBody(ok: boolean, text: string, max = 1000): string | undefined {
  if (ok) return undefined;
  return text
    .slice(0, max)
    .replace(/[^\s"'<>,;:]+@[^\s"'<>,;:]+\.[^\s"'<>,;:]+/g, '[e-mail]')
    .replace(/\+?\(?\d(?:[\s().\/-]{0,2}\d){9,}/g, '[número]');
}
