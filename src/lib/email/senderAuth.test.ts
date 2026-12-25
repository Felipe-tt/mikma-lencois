import { describe, it, expect } from 'vitest';

import { senderAuthFrom } from './senderAuth';

const AR = 'Authentication-Results';

describe('senderAuthFrom', () => {
  it('DMARC pass: autenticado', () => {
    expect(
      senderAuthFrom(
        {
          [AR]: 'mx.example; spf=pass smtp.mailfrom=gmail.com; dkim=pass header.d=gmail.com; dmarc=pass header.from=gmail.com',
        },
        'ana@gmail.com',
      ),
    ).toBe('pass');
  });

  it('DMARC fail: falha, mesmo com um "pass" forjado junto', () => {
    expect(
      senderAuthFrom(
        { [AR]: ['x; dmarc=pass header.from=gmail.com', 'mx; spf=fail; dmarc=fail header.from=gmail.com'] },
        'ana@gmail.com',
      ),
    ).toBe('fail');
  });

  it('DKIM pass de outro domínio não autentica o From', () => {
    expect(senderAuthFrom({ [AR]: 'mx; spf=softfail; dkim=pass header.d=atacante.com' }, 'ana@gmail.com')).toBe('fail');
  });

  it('DKIM pass alinhado (subdomínio, .com.br) autentica', () => {
    expect(
      senderAuthFrom({ 'authentication-results': 'mx; dkim=pass header.d=mail.loja.com.br' }, 'ana@loja.com.br'),
    ).toBe('pass');
  });

  it('Received-SPF fail sem DKIM: falha', () => {
    expect(senderAuthFrom({ 'Received-SPF': 'Fail (mx: domain does not designate 1.2.3.4)' }, 'ana@gmail.com')).toBe(
      'fail',
    );
  });

  it('pass só em comentário não conta', () => {
    expect(senderAuthFrom({ [AR]: 'mx; spf=none (dkim=pass header.d=gmail.com)' }, 'ana@gmail.com')).toBe('none');
  });

  it('sem cabeçalhos: sem resultado', () => {
    expect(senderAuthFrom(null, 'ana@gmail.com')).toBe('none');
    expect(senderAuthFrom({ Subject: 'x' }, 'ana@gmail.com')).toBe('none');
  });
});
