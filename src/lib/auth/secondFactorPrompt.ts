/**
 * Quem abre a janela do código de 6 dígitos (SecondFactorPromptHost). Fica
 * fora do secondFactor.ts porque a janela é montada em toda página, e aquele
 * arquivo traz o SDK do Auth junto.
 */
type AskCode = (factorName: string, retry: boolean) => Promise<string | null>;
let askCode: AskCode | null = null;

/** O SecondFactorPromptHost se registra aqui ao montar. */
export function registerSecondFactorPrompt(fn: AskCode | null) {
  askCode = fn;
}

export const pedirCodigo = () => askCode;
