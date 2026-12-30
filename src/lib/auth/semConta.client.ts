/**
 * Navegador onde ninguém entrou: a vitrine não precisa do SDK do Auth para
 * abrir. Ele travava o celular no meio do carregamento, a cada visita, só para
 * confirmar que não havia conta. Aqui ele espera a primeira ação da pessoa.
 */
const MARCA = 'mikma-sem-conta';
const BANCO = 'firebaseLocalStorageDb';

/** Só a vitrine: nas outras páginas (login, pedido pelo link do e-mail) a conta pode chegar sem toque. */
const VITRINE = /^\/(produtos(\/[^/]+)?|sobre|guia-de-tamanhos)?\/?$/;

const ACOES = ['pointerdown', 'pointermove', 'touchstart', 'scroll', 'keydown', 'click', 'focusin', 'focus'];

/** O que o Firebase respondeu por último: há conta neste navegador ou não. */
export function marcarConta(tem: boolean) {
  try {
    if (tem) localStorage.removeItem(MARCA);
    else localStorage.setItem(MARCA, '1');
  } catch {
    /* sem storage: a próxima visita confere de novo */
  }
}

/** Já se sabe que ninguém entrou neste navegador. Na dúvida, false. */
export function visitanteConhecido(): boolean {
  try {
    return !!localStorage.getItem(MARCA);
  } catch {
    return false;
  }
}

/** Na dúvida, false: aí o login carrega na hora, como sempre. */
async function ninguemEntrou(): Promise<boolean> {
  try {
    if (visitanteConhecido()) return true;
    // Sem a marca: primeira visita, ou quem já tinha entrado antes dela existir.
    if (Object.keys(localStorage).some(k => k.startsWith('firebase:'))) return false;
    return !(await indexedDB.databases()).some(b => b.name === BANCO);
  } catch {
    return false;
  }
}

/**
 * Chama `carregar` agora ou, na vitrine de quem nunca entrou, na primeira ação
 * (e avisa em `semConta` que não há conta a esperar). Devolve como cancelar.
 */
export function quandoPrecisarDaConta(carregar: () => void, semConta: () => void): () => void {
  const fim = new AbortController();
  const ja = () => {
    if (fim.signal.aborted) return;
    fim.abort();
    carregar();
  };
  if (!VITRINE.test(location.pathname)) ja();
  else {
    for (const a of ACOES) window.addEventListener(a, ja, { capture: true, passive: true, signal: fim.signal });
    void ninguemEntrou().then(vazio => {
      if (!vazio) ja();
      else if (!fim.signal.aborted) semConta();
    });
  }
  return () => fim.abort();
}
