type Aparelho = Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };

/** Economia de dados ou celular bem antigo (até 1 GB): fica o quadro parado, sem baixar a cena. */
export const economiza = () => {
  const { connection, deviceMemory = 8 } = navigator as Aparelho;
  return connection?.saveData === true || deviceMemory <= 1;
};
/**
 * Celular fraco de verdade (até 2 GB): a cena vem mais leve e sem vento, e ao
 * primeiro atraso para de vez. O navegador arredonda a memória para baixo, por
 * isso o corte não sobe: pegaria aparelho bom. Os outros a cena mede rodando.
 */
export const fraco = () => {
  const { deviceMemory = 8, hardwareConcurrency = 8 } = navigator as Aparelho;
  return deviceMemory <= 2 || hardwareConcurrency < 4;
};
