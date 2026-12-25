/**
 * Vibração curta para confirmar um toque sem olhar a tela. Só o Android
 * tem (o Safari do iPhone não implementa a Vibration API); onde não houver,
 * ou durante a renderização no servidor, não faz nada.
 */
export function vibrate(pattern: number | number[] = 12): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* sem vibração */
  }
}
