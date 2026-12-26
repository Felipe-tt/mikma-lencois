import { PanelToast } from '@/components/panel/PanelToast';

import type { StockModel } from './stockModel';

// Aviso do que foi feito, com Desfazer quando dá.
export function StockToast({ f }: { f: StockModel }) {
  const { toast, setToast } = f;
  return (
    <PanelToast
      msg={toast?.msg}
      onDone={() => setToast(null)}
      resetKey={toast}
      action={toast?.onUndo ? { label: 'Desfazer', onClick: toast.onUndo } : undefined}
    />
  );
}
