'use client';
import { ErrorScreen } from '@/components/ErrorScreen';
import { fontSans, fontDisplay } from '@/lib/content/fonts';

import './globals.css';

// Só chega aqui erro do layout raiz: os da loja e do painel param no
// error.tsx de cada um, que mantém o cabeçalho, e o resto no app/error.tsx.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    // Substitui o layout raiz inteiro, então traz as próprias fontes e o
    // CSS (sem isso o título caía no serif do sistema).
    <html lang="pt-BR" className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <body>
        <ErrorScreen error={error} reset={reset} />
      </body>
    </html>
  );
}
