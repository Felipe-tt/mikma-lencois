import { NextResponse } from 'next/server';

/**
 * Id que o Firestore aceita como documento. Um id vindo da URL com "/"
 * (ex.: um link quebrado que colou a URL de uma foto em /produtos/...)
 * fazia o .doc(id) lançar erro e virar página 500 em vez de 404.
 *
 * Nas rotas da API é também trava de acesso: o Next decodifica %2F no
 * parâmetro, e .doc('pedido/sub/doc') aponta para outro documento (uma
 * subcoleção), fora do que a rota confere.
 */
export function isDocId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    !id.includes('/') &&
    id !== '.' &&
    id !== '..' &&
    !/^__.*__$/.test(id) &&
    Buffer.byteLength(id, 'utf8') <= 1500
  );
}

/** Resposta 400 para id de documento inválido vindo da URL. */
export function invalidDocId(): NextResponse {
  return NextResponse.json({ error: 'Identificador inválido' }, { status: 400 });
}
