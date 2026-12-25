'use client';

import { useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconCheck, IconListCheck } from '@/components/ui/Icon';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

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
      const { res, data } = await callApi<AuditResult>('/api/painel/inventory-audit');
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível rodar a verificação.');
        return;
      }
      setResult(data as AuditResult);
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
      detail:
        'Isso ajusta só a quantidade reservada para pedidos em aberto, recalculada a partir dos pedidos que existem agora. O estoque físico não é alterado, e cada ajuste fica registrado no histórico do item.',
      confirmLabel: 'Corrigir reservas',
    });
    if (!confirmed) return;

    setFixing(true);
    setError(null);
    try {
      const { res, data } = await callApi<{ corrected: number; skipped: number }>('/api/painel/inventory-audit', {
        method: 'POST',
      });
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível corrigir.');
        return;
      }
      setFixed({ corrected: data.corrected ?? 0, skipped: data.skipped ?? 0 });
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
          <p className="text-[15px] font-semibold text-ink sm:text-[13px]">Peças presas em pedidos não pagos</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-faint sm:text-[12px]">
            Peças separadas para pedidos que nunca foram pagos podem ficar presas e sumir da venda. Aqui você confere e
            libera.
          </p>
        </div>
        <button
          onClick={run}
          disabled={running || fixing}
          className="border border-mist bg-white flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink disabled:opacity-50 sm:text-[13px] dark:bg-warm"
        >
          <IconListCheck size={13} />
          {running ? 'Verificando…' : 'Verificar agora'}
        </button>
      </div>

      {error && (
        <p className="border mt-3 rounded-lg border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]">
          {error}
        </p>
      )}

      {fixed && (
        <p className="border mt-3 rounded-lg border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-700 sm:text-[12px]">
          {plural(fixed.corrected, 'reserva corrigida', 'reservas corrigidas')}.
          {fixed.skipped > 0 &&
            ` ${plural(fixed.skipped, 'pulada porque mudou', 'puladas porque mudaram')} durante a correção, rode de novo para conferir.`}
        </p>
      )}

      {result && (
        <div className="border-mist mt-4 border-t pt-4">
          {mismatchCount === 0 ? (
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <IconCheck size={12} />
              </span>
              <p className="text-[15px] text-mid sm:text-[13px]">
                Tudo certo. Nenhuma peça presa em pedido não pago
                <span className="text-faint">
                  {' '}
                  ·{' '}
                  {plural(
                    result.summary.pendingOrdersChecked,
                    'pedido em aberto conferido',
                    'pedidos em aberto conferidos',
                  )}
                </span>
              </p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                  <IconAlert size={12} />
                </span>
                <p className="text-[15px] font-semibold text-ink sm:text-[13px]">
                  {plural(mismatchCount, 'item', 'itens')} com reserva diferente do esperado
                </p>
              </div>

              <div className="mb-3 flex flex-col gap-1.5">
                {result.skuMismatches.slice(0, 8).map(m => (
                  <div
                    key={m.sku}
                    className="flex items-center justify-between gap-3 rounded-lg bg-warm px-3 py-2 text-[13px] sm:text-[12px]"
                  >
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
                  <p className="px-1 text-[13px] text-faint sm:text-[12px]">
                    e mais {result.skuMismatches.length - 8}…
                  </p>
                )}
              </div>

              <button
                onClick={fix}
                disabled={fixing || running}
                className="w-full rounded-lg bg-ink px-5 py-2.5 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[12.5px]"
              >
                {fixing ? 'Corrigindo…' : 'Corrigir reservas'}
              </button>
            </>
          )}

          {result.summary.suspiciousCancellationCount > 0 && (
            <div className="border-mist mt-4 border-t pt-3">
              <p className="border rounded-lg border-amber-200 bg-amber-50 px-3 py-2 text-[13px] leading-relaxed text-amber-800 sm:text-[12px]">
                <strong>
                  {result.summary.suspiciousCancellationCount === 1
                    ? '1 pedido cancelado que consta como pago.'
                    : `${result.summary.suspiciousCancellationCount} pedidos cancelados que constam como pagos.`}
                </strong>{' '}
                Isso não é corrigido automaticamente porque envolve dinheiro recebido, confira um a um no painel de
                pedidos.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
