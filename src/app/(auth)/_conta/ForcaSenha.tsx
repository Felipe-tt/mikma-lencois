'use client';
import { useEffect, useState } from 'react';

import { checkPassword, PASSWORD_MIN, type PasswordReport } from '@/lib/validation/password';

const NIVEL = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Excelente'];

/**
 * Força da senha (zxcvbn pt-br + senhas vazadas), a mesma regra do servidor,
 * com 400 ms de folga entre teclas. Versão das telas de conta: quatro
 * traços que se fecham e uma frase só. O texto fica no mesmo lugar o tempo
 * todo (sem pulo de altura enquanto confere).
 */
export function ForcaSenha({ id, senha, email }: { id: string; senha: string; email: string }) {
  const [laudo, setLaudo] = useState<{ de: string; r: PasswordReport } | null>(null);

  useEffect(() => {
    if (senha.length < PASSWORD_MIN) return;
    let cancelado = false;
    const t = setTimeout(() => {
      checkPassword(senha, { email }).then(r => {
        if (!cancelado) setLaudo({ de: senha, r });
      });
    }, 400);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [senha, email]);

  const atual = laudo && laudo.de === senha ? laudo.r : null;
  let frase: string;
  if (!senha) frase = `Use ${PASSWORD_MIN} ou mais caracteres. Uma frase longa vale mais que símbolos.`;
  else if (senha.length < PASSWORD_MIN) {
    const falta = PASSWORD_MIN - senha.length;
    frase = falta === 1 ? 'Falta 1 caractere.' : `Faltam ${falta} caracteres.`;
  } else if (!atual) frase = 'Conferindo a senha…';
  else frase = `${NIVEL[atual.score]}.${atual.error ? ` ${atual.error}` : ''}`;

  const nivel = atual ? Math.max(atual.score, 1) : 0;
  return (
    <div className="mt-3">
      <div aria-hidden="true" className="aut-forca" data-nivel={nivel}>
        <span />
        <span />
        <span />
        <span />
      </div>
      <p id={id} aria-live="polite" className="aut-dica">
        {frase}
        {atual && !atual.error && atual.suggestions[0] ? ` ${atual.suggestions[0]}` : ''}
      </p>
    </div>
  );
}
