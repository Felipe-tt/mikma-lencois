import type { SnapshotListenOptions } from 'firebase/firestore';

/**
 * Com o cache persistente, uma leitura que já está no aparelho chega primeiro
 * do cache. Se o servidor só confirma o mesmo resultado (continua vazio, o doc
 * continua sem o dado), o SDK não manda evento novo, a não ser que se peçam as
 * mudanças de metadados. Quem ignora o vazio do cache precisa destas opções,
 * senão espera para sempre (esqueleto eterno).
 */
export const ESPERA_SERVIDOR: SnapshotListenOptions = { includeMetadataChanges: true };

/** Vazio vindo só do cache ainda não é resposta: espera o servidor confirmar. */
export function aguardaServidor(vazio: boolean, s: { metadata: { fromCache: boolean } }): boolean {
  return vazio && s.metadata.fromCache;
}
