import { describe, expect, it } from 'vitest';

import { parseAbacateData } from './abacatepayApi';

describe('parseAbacateData', () => {
  it('devolve o data da resposta', () => {
    expect(parseAbacateData('{"data":{"id":"pix_1","brCode":"000"}}')).toEqual({ id: 'pix_1', brCode: '000' });
  });
  it('null para corpo que não é o JSON esperado', () => {
    expect(parseAbacateData('<html>erro</html>')).toBeNull();
    expect(parseAbacateData('')).toBeNull();
    expect(parseAbacateData('null')).toBeNull();
    expect(parseAbacateData('{"error":"x"}')).toBeNull();
    expect(parseAbacateData('{"data":"texto"}')).toBeNull();
  });
});
