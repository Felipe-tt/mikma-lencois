import { SwipeToDismiss } from '@/components/ui/SwipeToDismiss';
import { Toast } from '@/components/ui/Toast';

import type { CartModel } from './cartModel';

// "Desfazer" some sozinho em 6 s; o tempo para com o mouse ou o foco nele.
export function UndoBar({ f }: { f: CartModel }) {
  const { lastRemoved, setLastRemoved, undoRemove } = f;
  return (
    <Toast
      open={!!lastRemoved}
      duration={6000}
      onTimeout={() => setLastRemoved(null)}
      resetKey={lastRemoved}
      from="above-mobile"
      className="fixed top-[72px] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 sm:top-auto sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
    >
      {/* Arrastar para o lado dispensa o aviso (antes ele não saía). */}
      {lastRemoved && (
        <SwipeToDismiss
          onDismiss={() => setLastRemoved(null)}
          className="flex items-center gap-3 rounded-full bg-ink py-1.5 pr-1.5 pl-5 text-paper shadow-lg"
        >
          <span className="min-w-0 flex-1 truncate text-[13px]">
            <span className="font-semibold">Item removido</span>
            <span className="text-paper/60"> · {lastRemoved.item.productName}</span>
          </span>
          <button
            type="button"
            onClick={undoRemove}
            className="relative h-10 shrink-0 rounded-full bg-paper/10 px-4 text-[13px] font-semibold text-paper transition-[background-color,scale] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] hover:bg-paper/20 active:scale-[0.96]"
          >
            Desfazer
          </button>
        </SwipeToDismiss>
      )}
    </Toast>
  );
}
