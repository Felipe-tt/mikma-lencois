'use client';

import { plural } from '@/lib/plural';
import { useState } from 'react';
import { auth } from '@/lib/firebase/client';
import { IconAlert, IconCheck, IconListCheck } from '@/components/ui/Icon';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

interface SkuMismatch {
  sku: string;
  productId: string;
  currentReserved: number;
  expectedReserved: number;
  diff: number;
}

interface AuditResult {
  summary: {
    pendingOrdersChecked: number;
    inventoryItemsChecked: number;
    skuMismatchCount: number;
    suspiciousCancellationCount: number;
  };
  skuMismatches: SkuMismatch[];
  suspiciousCancellations: Array<{ orderId: string; totalCents?: number }>;
}

/**
 * "Reserva" é a quantidade que já está separada para pedidos aguardando
 * pagamento — não é estoque físico. Esse número é mantido por incrementos
 * e decrementos espalhados por vários pontos (checkout, webhook de
 * pagamento, cancelamento, expiração), então pode desandar: uma reserva
 * que não foi liberada trava peça que já podia estar à venda.
 *
 * Este painel recalcula o valor certo a partir dos pedidos em aberto e
 * mostra a diferença. Corrigir só mexe em `reserved`, nunca no estoque
 * físico (`quantity`), que só uma contagem na prateleira confirma.
 */
export function InventoryAuditPanel() {
  const [result, setResult] = useState<AuditResult | null>(null);
  const [running, setRunning] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixed, setFixed] = useState<{ corrected: number; skipped: number } | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    setFixed(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/painel/inventory-audit', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível rodar a verificação.');
        return;
      }
      setResult(data);
    } catch {
      setError('Erro de conexão. Verifique sua internet e tente de novo.');
    } finally {
      setRunning(false);
    }
  }

  async function fix() {
    if (!result) return;
    const { confirmed } = await confirmDialog({
      message: `Corrigir ${plural(result.summary.skuMismatchCount, 'reserva', 'reservas')}?`,
      detail: 'Isso ajusta só a quantidade reservada para pedidos em aberto, recalculada a partir dos pedidos que existem agora. O estoque físico não é alterado, e cada ajuste fica registrado no histórico do item.',
      confirmLabel: 'Corrigir reservas',
    });
    if (!confirmed) return;

    setFixing(true);
    setError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/painel/inventory-audit', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível corrigir.');
        return;
      }
      setFixed({ corrected: data.corrected, skipped: data.skipped });
      await run();
    } catch {
      setError('Erro de conexão. Verifique sua internet e tente de novo.');
    } finally {
      setFixing(false);
    }
  }

  const mismatchCount = result?.summary.skuMismatchCount ?? 0;

  return (
    <div className="border border-mist bg-paper mb-5 rounded-xl p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <p className="text-[13px] font-semibold text-ink">Peças presas em pedidos não pagos</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-faint">
            Peças separadas para pedidos que nunca foram pagos podem ficar presas e sumir da venda.
            Aqui você confere e libera.
          </p>
        </div>
        <button
          onClick={run}
          disabled={running || fixing}
          className="border border-mist bg-white flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-[12.5px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink disabled:opacity-50 dark:bg-warm"
        >
          <IconListCheck size={13} />
          {running ? 'Verificando…' : 'Verificar agora'}
        </button>
      </div>

      {error && (
        <p className="border mt-3 rounded-lg border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">{error}</p>
      )}

      {fixed && (
        <p className="border mt-3 rounded-lg border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">
          {plural(fixed.corrected, 'reserva corrigida', 'reservas corrigidas')}.
          {fixed.skipped > 0 && ` ${plural(fixed.skipped, 'pulada porque mudou', 'puladas porque mudaram')} durante a correção, rode de novo para conferir.`}
        </p>
      )}

      {result && (
        <div className="border-mist mt-4 border-t pt-4">
          {mismatchCount === 0 ? (
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <IconCheck size={12} />
              </span>
              <p className="text-[13px] text-mid">
                Tudo certo. Nenhuma peça presa em pedido não pago
                <span className="text-faint"> · {plural(result.summary.pendingOrdersChecked, 'pedido em aberto conferido', 'pedidos em aberto conferidos')}</span>
              </p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                  <IconAlert size={12} />
                </span>
                <p className="text-[13px] font-semibold text-ink">
                  {plural(mismatchCount, 'item', 'itens')} com reserva diferente do esperado
                </p>
              </div>

              <div className="mb-3 flex flex-col gap-1.5">
                {result.skuMismatches.slice(0, 8).map(m => (
                  <div key={m.sku} className="flex items-center justify-between gap-3 rounded-lg bg-warm px-3 py-2 text-[12px]">
                    <span className="truncate font-mono text-faint">{m.sku}</span>
                    <span className="tabular-nums shrink-0 text-mid">
                      de {m.currentReserved} para <strong className="text-ink">{m.expectedReserved}</strong>
                      <span className={m.diff > 0 ? 'ml-1.5 text-amber-700' : 'ml-1.5 text-blue-700'}>
                        ({m.diff > 0 ? `libera ${m.diff}` : `reserva ${Math.abs(m.diff)}`})
                      </span>
                    </span>
                  </div>
                ))}
                {result.skuMismatches.length > 8 && (
                  <p className="px-1 text-[11px] text-faint">e mais {result.skuMismatches.length - 8}…</p>
                )}
              </div>

              <button
                onClick={fix}
                disabled={fixing || running}
                className="w-full rounded-lg bg-ink px-5 py-2.5 text-[12.5px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto"
              >
                {fixing ? 'Corrigindo…' : 'Corrigir reservas'}
              </button>
            </>
          )}

          {result.summary.suspiciousCancellationCount > 0 && (
            <div className="border-mist mt-4 border-t pt-3">
              <p className="border rounded-lg border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
                <strong>{result.summary.suspiciousCancellationCount === 1 ? '1 pedido cancelado que consta como pago.' : `${result.summary.suspiciousCancellationCount} pedidos cancelados que constam como pagos.`}</strong>{' '}
                Isso não é corrigido automaticamente porque envolve dinheiro recebido, confira um a um no painel de pedidos.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
