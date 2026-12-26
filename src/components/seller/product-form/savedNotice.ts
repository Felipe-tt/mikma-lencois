// Aviso de "salvo" que a edição deixa para a lista de produtos mostrar.
const SAVED_KEY = 'painel-produtos-salvo';

/** Guarda o aviso de "salvo" para a lista mostrar quando abrir. */
export function rememberSaved(msg: string) {
  try {
    sessionStorage.setItem(SAVED_KEY, msg);
  } catch {
    /* sem sessionStorage: a lista abre sem o aviso */
  }
}

export function takeSaved(): string {
  try {
    const msg = sessionStorage.getItem(SAVED_KEY) ?? '';
    sessionStorage.removeItem(SAVED_KEY);
    return msg;
  } catch {
    return '';
  }
}
