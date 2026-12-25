/**
 * localStorage que não lança. Com os dados do site bloqueados no navegador
 * (ou na renderização no servidor), só acessar localStorage já dá erro; aqui
 * a leitura volta null e a escrita é ignorada.
 */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sem storage */
  }
}
