/**
 * Id que o Firestore aceita como documento. Um id vindo da URL com "/"
 * (ex.: um link quebrado que colou a URL de uma foto em /produtos/...)
 * fazia o .doc(id) lançar erro e virar página 500 em vez de 404.
 */
export function isDocId(id: unknown): id is string {
  return typeof id === 'string'
    && id.length > 0
    && !id.includes('/')
    && id !== '.' && id !== '..'
    && !/^__.*__$/.test(id)
    && Buffer.byteLength(id, 'utf8') <= 1500;
}
