import { MapaEstoque } from '@/components/painel/estoque/MapaEstoque';
import { InventoryAuditPanel } from '@/components/painel/InventoryAuditPanel';
import { NovaVendaSheet } from '@/components/painel/NovaVendaSheet';

import type { StockModel } from './stockModel';

// Mapa, venda pelas fotos, auditoria e o aviso da contagem.
export function StockViews({ f }: { f: StockModel }) {
  const { items, setSearch, mode, subview, setSubview, setOnlyLow, showToast } = f;
  return (
    <>
      {mode === 'dia' && subview === 'mapa' && (
        <MapaEstoque
          items={items}
          onVender={() => {
            setSubview('grade');
            window.scrollTo({ top: 0 });
          }}
          onCorrigir={item => {
            setSearch(item.productName || '');
            setOnlyLow(false);
            setSubview('lista');
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      {mode === 'dia' && subview === 'grade' && (
        <NovaVendaSheet embedded items={items} onDone={(msg, onUndo) => showToast(msg, onUndo)} />
      )}

      {mode === 'dia' && <InventoryAuditPanel />}

      {mode === 'contagem' && (
        <div className="border mb-5 rounded-xl border-blue-100 bg-blue-50 px-4 py-3 text-[15px] text-blue-900 sm:text-[13px]">
          Conte as peças <strong>que estão na loja agora</strong> e digite o número de cada uma. Conte também as já
          separadas para pedidos pagos. No fim, toque em Salvar contagem: só o que você mudou é salvo.
        </div>
      )}
    </>
  );
}
