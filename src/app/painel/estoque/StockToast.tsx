import { IconCheck } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';

import type { StockModel } from './stockModel';

// Aviso do que foi feito, com Desfazer quando dá.
export function StockToast({ f }: { f: StockModel }) {
  const { toast, setToast } = f;
  return (
    <Toast
      open={!!toast}
      duration={toast?.onUndo ? 5000 : 2600}
      onTimeout={() => setToast(null)}
      resetKey={toast}
      className="above-panel-tabbar-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:w-auto"
    >
      {toast && (
        <div className="flex items-center gap-3 rounded-lg bg-ink px-5 py-3 text-[15px] font-semibold text-paper shadow-lg sm:text-[13px]">
          <IconCheck size={14} className="shrink-0" />
          <span className="flex-1">{toast.msg}</span>
          {toast.onUndo && (
            <button
              onClick={() => {
                toast.onUndo!();
                setToast(null);
              }}
              className="-my-3 -mr-2 min-h-12 shrink-0 px-2 underline decoration-white/50 underline-offset-2 hover:decoration-white"
            >
              Desfazer
            </button>
          )}
        </div>
      )}
    </Toast>
  );
}
