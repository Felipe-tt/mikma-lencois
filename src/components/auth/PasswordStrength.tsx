'use client';
import { useEffect, useState } from 'react';

import { checkPassword, PASSWORD_MIN, type PasswordReport } from '@/lib/validation/password';

const STRENGTH_LABELS = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Excelente'];
const STRENGTH_COLORS = ['bg-red-500', 'bg-red-400', 'bg-yellow-400', 'bg-green-500', 'bg-green-600'];

/**
 * Indicador de força (zxcvbn pt-br) com checagem de senhas vazadas (HIBP),
 * com debounce de 400 ms. É a mesma regra que o servidor usa ao criar a
 * conta e ao trocar a senha: no "Nova senha" o medidor antigo pedia
 * maiúscula e número e chamava de "forte" senha que o servidor recusava.
 */
export function PasswordStrength({ password, email, id }: { password: string; email: string; id?: string }) {
  const [report, setReport] = useState<{ for: string; r: PasswordReport } | null>(null);

  useEffect(() => {
    if (password.length < PASSWORD_MIN) return;
    let cancelled = false;
    const t = setTimeout(() => {
      checkPassword(password, { email }).then(r => {
        if (!cancelled) setReport({ for: password, r });
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [password, email]);

  if (!password) {
    return (
      <p id={id} className="mt-2 text-xs text-faint">
        Use {PASSWORD_MIN} ou mais caracteres. Uma frase longa é melhor que símbolos.
      </p>
    );
  }
  if (password.length < PASSWORD_MIN) {
    return (
      <p id={id} className="mt-2 text-xs text-faint" aria-live="polite">
        {PASSWORD_MIN - password.length === 1
          ? 'Falta 1 caractere.'
          : `Faltam ${PASSWORD_MIN - password.length} caracteres.`}
      </p>
    );
  }
  // Sem resultado ainda: as barras ficam no lugar (sem pulo de altura) e o
  // texto avisa que está conferindo. Resultado de uma senha anterior fica
  // esmaecido até o novo chegar, em vez de sumir e voltar a cada tecla.
  const stale = !report || report.for !== password;
  const r = report?.r;
  const filled = r ? Math.max(r.score, 1) : 0;
  return (
    <div id={id} className="mt-2 space-y-1.5" aria-live="polite">
      <div className={`flex gap-1 transition-opacity duration-200 ${stale ? 'opacity-50' : ''}`} aria-hidden="true">
        {[1, 2, 3, 4].map(i => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors duration-200 ${r && i <= filled ? STRENGTH_COLORS[r.score] : 'bg-mist'}`}
          />
        ))}
      </div>
      {!r ? (
        <p className="text-xs text-faint">Conferindo a senha…</p>
      ) : (
        <>
          <p className={`text-xs ${r.ok ? 'text-green-700' : 'text-red-600'}`}>
            {STRENGTH_LABELS[r.score]}
            {r.error ? `. ${r.error}` : ''}
          </p>
          {r.suggestions.slice(0, 2).map(sug => (
            <p key={sug} className="text-xs text-faint">
              {sug}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
