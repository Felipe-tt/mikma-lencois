'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

import { LabelScanner, type ScanResult } from '@/components/panel/LabelScanner';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconCheck } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { beep } from '@/lib/inventory/beep';
import { readableCode, EXIT_REASON_LABEL, type Piece } from '@/lib/inventory/pieceCodes';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import { Notice, PieceRow, Pills } from './PiecesUi';
import { primaryButton, stepTitle } from './styles';

type ReasonId = 'balcao' | 'defeito' | 'brinde';
const REASONS = [
  { valor: 'balcao', nome: 'Venda' },
  { valor: 'defeito', nome: 'Defeito' },
  { valor: 'brinde', nome: 'Brinde' },
] as const;

export const STATUS_LABEL: Record<Piece['status'], string> = {
  estoque: 'no estoque',
  pedido: 'separada para um pedido',
  saida: 'já saiu do estoque',
};

/** Saída pelo leitor: bipa as peças, confere a lista e dá baixa de uma vez. */
export function ScanOut() {
  const [reason, setReason] = useState<ReasonId>('balcao');
  const [scannedPieces, setScannedPieces] = useState<Piece[]>([]);
  const [notice, setNotice] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [sending, setSending] = useState(false);
  const [doneInfo, setDoneInfo] = useState<{ codigos: string[]; texto: string; motivo: string } | null>(null);
  const scannedRef = useRef(scannedPieces);
  useEffect(() => {
    scannedRef.current = scannedPieces;
  }, [scannedPieces]);

  /** `curto`: o que aparece em cima do código, na câmera; `codigo`: de qual etiqueta é. */
  const signal = useCallback((kind: 'ok' | 'erro' | 'aviso', text: string, short = text, code?: string) => {
    beep(kind === 'ok' ? 'ok' : 'erro');
    setResult(r => ({ tipo: kind, n: (r?.n ?? 0) + 1, texto: short, codigo: code }));
    setNotice({ tipo: kind === 'ok' ? 'ok' : 'erro', texto: text });
  }, []);

  const onRead = useCallback(
    async (code: string) => {
      if (scannedRef.current.some(p => p.codigo === code)) {
        signal('aviso', 'Essa peça já está na lista.', 'Já está na lista', code);
        return;
      }
      try {
        const { res, data } = await callApi<{ peca: Piece }>(`/api/painel/pecas?codigo=${code}`);
        if (!res.ok || !data.peca) {
          signal('erro', data.error ?? 'Não foi possível ler a etiqueta.', data.error ?? 'Não deu para ler', code);
          return;
        }
        const piece = data.peca;
        if (piece.status !== 'estoque') {
          const st = STATUS_LABEL[piece.status];
          signal(
            'erro',
            `${piece.produto} (${readableCode(piece.codigo)}) ${st}.`,
            st.charAt(0).toUpperCase() + st.slice(1),
            code,
          );
          return;
        }
        setDoneInfo(null);
        setScannedPieces(l => (l.some(p => p.codigo === piece.codigo) ? l : [piece, ...l]));
        signal('ok', `${piece.produto}, ${piece.variacao}`, `${piece.produto} · ${piece.variacao}`, code);
      } catch {
        signal('erro', 'Sem conexão. Tente bipar de novo.', 'Sem conexão', code);
      }
    },
    [signal],
  );

  const sendRef = useRef({ list: '', id: '' });

  async function checkOut(confirmed = false) {
    setSending(true);
    try {
      const codes = scannedPieces.map(p => p.codigo);
      // O mesmo id enquanto a lista não muda: se a resposta se perder, tocar
      // de novo confere a baixa em vez de dizer que a peça já saiu.
      const list = `${reason} ${codes.join(' ')}`;
      if (sendRef.current.list !== list) sendRef.current = { list, id: crypto.randomUUID() };
      const { res, data } = await callApi('/api/painel/pecas/saida', {
        method: 'POST',
        body: { codigos: codes, motivo: reason, confirmado: confirmed, lote: sendRef.current.id },
      });
      if (!res.ok && data.code === 'reservada' && !confirmed) {
        // A peça pode ser de um pedido do site: só sai se a pessoa confirmar.
        setSending(false);
        const { confirmed } = await confirmDialog({
          message: 'Peça reservada para pedido',
          detail: `${data.error ?? ''} Dar baixa mesmo assim?`.trim(),
          confirmLabel: 'Dar baixa',
          variant: 'danger',
        });
        if (confirmed) await checkOut(true);
        return;
      }
      if (!res.ok) {
        signal('erro', data.error ?? 'Não foi possível dar baixa.');
        return;
      }
      setDoneInfo({
        codigos: codes,
        texto: `${plural(codes.length, 'peça saiu', 'peças saíram')} do estoque.`,
        motivo: EXIT_REASON_LABEL[reason],
      });
      setScannedPieces([]);
      setNotice(null);
    } catch {
      signal('erro', 'A internet falhou no meio. Toque em Dar baixa de novo: não desconta duas vezes.');
    } finally {
      setSending(false);
    }
  }

  async function undo() {
    if (!doneInfo) return;
    setSending(true);
    try {
      const { res, data } = await callApi('/api/painel/pecas/desfazer', {
        method: 'POST',
        body: { codigos: doneInfo.codigos },
      });
      if (!res.ok) {
        setNotice({ tipo: 'erro', texto: data.error ?? 'Não foi possível desfazer.' });
        return;
      }
      setDoneInfo(null);
      setNotice({ tipo: 'ok', texto: 'Desfeito. As peças voltaram ao estoque.' });
    } catch {
      setNotice({ tipo: 'erro', texto: 'Sem conexão. Tente desfazer de novo.' });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={`flex flex-col gap-4 ${scannedPieces.length ? 'pb-28 lg:pb-0' : ''}`}>
      <div className="flex flex-col gap-2">
        <p className={stepTitle}>Por que está saindo?</p>
        <Pills rotulo="Motivo da saída" opcoes={REASONS} valor={reason} onChange={setReason} />
      </div>

      <LabelScanner onCodigo={onRead} pausado={sending} retorno={result} />

      {notice && <Notice key={notice.texto} {...notice} />}

      {doneInfo && (
        <div className="leitor-pop flex flex-col gap-4 rounded-2xl bg-emerald-50 p-5 dark:bg-emerald-950/40">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={22} />
            </span>
            <div>
              <p className="text-[18px] leading-tight font-semibold text-emerald-950 dark:text-emerald-100">
                Pronto! {doneInfo.texto}
              </p>
              <p className="mt-0.5 text-[15px] text-emerald-900/80 sm:text-[14px] dark:text-emerald-200/80">
                {doneInfo.motivo}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={undo}
            disabled={sending}
            className="border bg-paper h-12 rounded-full border-emerald-900/20 text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
          >
            Desfazer
          </button>
        </div>
      )}

      {scannedPieces.length > 0 && (
        <section className="border border-mist bg-paper rounded-2xl">
          <h2 className="border-mist border-b px-4 py-3.5 text-[16px] font-semibold text-ink">
            {/* Cada bipe soma rolando o número, e a peça entra no topo da
                lista com um fade curto: dá para ver que entrou sem olhar duas vezes. */}
            <Rolling value={scannedPieces.length} className="tabular-nums" />{' '}
            {scannedPieces.length === 1 ? 'peça bipada' : 'peças bipadas'}
          </h2>
          <ul className="divide-y divide-mist px-4">
            {scannedPieces.map(p => (
              <PieceRow
                key={p.codigo}
                peca={p}
                className="animate-fade-up"
                acao={{
                  rotulo: `Tirar ${readableCode(p.codigo)} da lista`,
                  onClick: () => setScannedPieces(l => l.filter(x => x.codigo !== p.codigo)),
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {scannedPieces.length > 0 && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button
            type="button"
            onClick={() => checkOut()}
            disabled={sending}
            aria-busy={sending || undefined}
            className={`${primaryButton} w-full`}
          >
            <BusyLabel
              busy={sending}
              spinner="light"
              busyText="Salvando…"
              idle={`Dar baixa em ${plural(scannedPieces.length, 'peça', 'peças')}`}
            />
          </button>
        </div>
      )}
    </div>
  );
}
