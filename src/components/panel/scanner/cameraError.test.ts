import { describe, expect, it } from 'vitest';

import { cameraError } from './cameraError';

describe('erro da câmera', () => {
  it('permissão negada explica como liberar e deixa tentar de novo', () => {
    const e = cameraError('NotAllowedError');
    expect(e.retry).toBe(true);
    expect(e.text).toMatch(/permita a câmera/);
  });

  it('sem câmera não manda tentar de novo', () => {
    expect(cameraError('NotFoundError')).toEqual({
      text: 'Não achamos uma câmera neste aparelho. Digite o código da etiqueta abaixo.',
      retry: false,
    });
  });

  it('câmera presa em outro aplicativo', () => {
    expect(cameraError('NotReadableError').text).toMatch(/outro aplicativo/);
  });

  it('erro desconhecido sempre aponta o código digitado', () => {
    expect(cameraError(undefined).text).toMatch(/digite o código/);
  });
});
