'use client';
import { ErrorScreen } from '@/components/ErrorScreen';

// Erro numa página: fica dentro do layout, com o cabeçalho e o menu, em vez
// de trocar o site inteiro pela tela do global-error.
export default function SegmentError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} className="min-h-[60vh] rounded-2xl" painel />;
}
