import { describe, expect, it } from 'vitest';

import { whatsLink } from './whatsLink';

describe('whatsLink', () => {
  it('leva só o número curto do pedido no texto', () => {
    const url = whatsLink('https://wa.me/5547999990000', 'abcdefgh12345678', id => `Pedido #${id}.`);
    expect(url).toBe('https://wa.me/5547999990000?text=Pedido%20%2312345678.');
  });

  it('respeita parâmetros que o link já tem, e some sem WhatsApp da loja', () => {
    expect(whatsLink('https://api.whatsapp.com/send?phone=55', 'x12345678', id => id)).toBe(
      'https://api.whatsapp.com/send?phone=55&text=12345678',
    );
    expect(whatsLink(null, 'x', id => id)).toBeNull();
  });
});
