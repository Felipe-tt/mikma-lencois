import { NewSaleSheet } from '@/components/panel/NewSaleSheet';
import { StockMap } from '@/components/panel/stock/StockMap';
import { plural } from '@/lib/shared/plural';

import type { StockModel } from './stockModel';

// Mapa, venda pelas fotos e o aviso da contagem.
export function StockViews({ f }: { f: StockModel }) {
  const { items, setSearch, mode, subview, setSubview, setOnlyLow, setExpandedId, showToast } = f;
  const { salePending: pending, setSalePending: setPending } = f;
  // Peças marcadas e não confirmadas: a grade fica guardada ao trocar de tela.
  // Antes os toques sumiam calados, e a venda parecia registrada.
  const onGrid = mode === 'dia' && subview === 'grade';
  return (
    <>
      {mode === 'dia' && subview === 'mapa' && (
        <StockMap
          items={items}
          onVender={() => {
            setSubview('grade');
            window.scrollTo({ top: 0 });
          }}
          onCorrigir={item => {
            setSearch(item.productName || '');
            setOnlyLow(false);
            setSubview('lista');
            setExpandedId(item.id);
            // Já na peça tocada: a lista traz todas as cores e tamanhos do produto.
            setTimeout(
              () => document.querySelector(`[data-peca="${CSS.escape(item.id)}"]`)?.scrollIntoView({ block: 'center' }),
              50,
            );
          }}
        />
      )}

      {(onGrid || pending > 0) && (
        <div hidden={!onGrid}>
          <NewSaleSheet
            embedded
            items={items}
            onPending={setPending}
            onDone={(msg, onUndo) => showToast(msg, onUndo)}
          />
        </div>
      )}
      {mode === 'dia' && !onGrid && pending > 0 && (
        <div
          role="status"
          className="border mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 text-[15px] text-ink sm:text-[13px]"
        >
          <span>{plural(pending, 'peça marcada', 'peças marcadas')} em Vender / Chegou, ainda sem confirmar.</span>
          <button
            type="button"
            onClick={() => {
              setSubview('grade');
              window.scrollTo({ top: 0 });
            }}
            className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 font-semibold text-paper transition-colors hover:bg-ink/80"
          >
            Voltar e confirmar
          </button>
        </div>
      )}

      {mode === 'contagem' && (
        <div className="border mb-5 rounded-xl border-blue-100 bg-blue-50 px-4 py-3 text-[15px] text-blue-900 sm:text-[13px]">
          Conte as peças <strong>que estão na loja agora</strong> e digite o número de cada uma. Conte também as já
          separadas para pedidos pagos. No fim, toque em Salvar contagem: só o que você mudou é salvo.
        </div>
      )}
    </>
  );
}
