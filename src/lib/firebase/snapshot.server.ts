import type { SnapshotListenOptions } from 'firebase/firestore';

/**
 * Com o cache persistente, uma leitura que já está no aparelho chega primeiro
 * do cache. Se o servidor só confirma o mesmo resultado (continua vazio, o doc
 * continua sem o dado), o SDK não manda evento novo, a não ser que se peçam as
 * mudanças de metadados. Quem ignora o vazio do cache precisa destas opções,
 * senão espera para sempre (esqueleto eterno).
 */
export const WAIT_FOR_SERVER: SnapshotListenOptions = { includeMetadataChanges: true };

/** Vazio vindo só do cache ainda não é resposta: espera o servidor confirmar. */
export function awaitsServer(empty: boolean, s: { metadata: { fromCache: boolean } }): boolean {
  return empty && s.metadata.fromCache;
}

/**
 * Lista ou pedido que chega vazio só do aparelho: espera o servidor um pouco
 * e, sem resposta, avisa que não carregou. Antes a tela dizia "nenhum ainda"
 * ou "não encontrado" com o sinal ruim. Se a resposta vier depois, ela entra.
 */
export function emptyGate(onFail: () => void, waitMs = 6_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let answered = false;
  return {
    /** Verdadeiro: este vazio ainda não é resposta, ignore. */
    holds(empty: boolean, s: { metadata: { fromCache: boolean } }): boolean {
      clearTimeout(timer);
      // Já respondeu uma vez: a internet que cai depois não apaga a tela.
      if (!s.metadata.fromCache) answered = true;
      if (answered || !awaitsServer(empty, s)) return false;
      timer = setTimeout(onFail, navigator.onLine === false ? Math.min(waitMs, 500) : waitMs);
      return true;
    },
    stop: () => clearTimeout(timer),
  };
}
