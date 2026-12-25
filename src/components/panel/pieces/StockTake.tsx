'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { LabelScanner, type ScanResult } from '@/components/panel/LabelScanner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconCheck, IconInfo, IconListCheck, IconSearch, IconStore } from '@/components/ui/Icon';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { beep } from '@/lib/inventory/beep';
import { failureNotice, sendInBatches } from '@/lib/inventory/pieceBatches';
import { readableCode, type Piece } from '@/lib/inventory/pieceCodes';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import {
  Notice,
  VariantCard,
  ChooseVariant,
  ProductPhoto,
  PieceRow,
  variantParts,
  SizeBadge,
  type VariantItem,
} from './PiecesUi';
import { STATUS_LABEL } from './ScanOut';
import { primaryButton, secondaryButton, boxClass, stepTitle } from './styles';

type Item = VariantItem & { quantity: number };
interface Summary {
  faltando: Piece[];
  foraDoLugar: Piece[];
  desconhecidos: string[];
  semEtiqueta: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>;
  lidas: number;
}
interface Draft {
  escopo: string;
  codigos: string[];
}

/** O bipado fica no aparelho: recarregar a página no meio não perde a contagem. */
const DRAFT_KEY = 'inventario-pecas';

function readDraft(): Draft {
  try {
    const r = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '') as Draft;
    if (Array.isArray(r.codigos) && typeof r.escopo === 'string') return r;
  } catch {
    /* sem rascunho */
  }
  return { escopo: '', codigos: [] };
}
function saveDraft(r: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(r));
  } catch {
    /* só conveniência */
  }
}

function inBatches(url: string, codes: string[]) {
  return sendInBatches(codes, async chunk => {
    const { res, data } = await callApi<{ baixa: number }>(url, { method: 'POST', body: { codigos: chunk } });
    return { ok: res.ok, erro: data.error, baixa: data.baixa };
  });
}

/**
 * Inventário por varredura: bipa tudo o que está na prateleira e o painel
 * diz o que sumiu, o que apareceu fora do lugar e o que ainda não tem
 * etiqueta. Nada muda sem a pessoa confirmar.
 */
export function StockTake({ onEtiquetar }: { onEtiquetar: (sku: string, quantity: number) => void }) {
  const { items } = useInventoryItems<Item>('inventario');
  // A aba abre por toque, já no navegador: o rascunho salvo entra direto.
  const [draft] = useState(readDraft);
  const [scope, setScope] = useState(draft.escopo);
  const [codes, setCodes] = useState<string[]>(draft.codigos);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);

  const [choosing, setChoosing] = useState(false);
  const sorted = useMemo(
    () =>
      [...items].sort((a, b) =>
        `${a.productName ?? ''} ${variantLabel(a.variant)}`.localeCompare(
          `${b.productName ?? ''} ${variantLabel(b.variant)}`,
        ),
      ),
    [items],
  );
  const chosen = items.find(i => i.id === scope);

  const codesRef = useRef(codes);
  useEffect(() => {
    codesRef.current = codes;
  }, [codes]);

  const onRead = useCallback((code: string) => {
    const list = codesRef.current;
    if (list.includes(code)) {
      // Já contada: só avisa na câmera, sem bipe (a etiqueta parada na
      // frente da lente seria lida de novo a cada poucos segundos).
      setResult(r => ({ tipo: 'aviso', n: (r?.n ?? 0) + 1, texto: 'Essa já foi contada', codigo: code }));
      return;
    }
    const updated = [...list, code];
    codesRef.current = updated;
    setCodes(updated);
    saveDraft({ escopo: scopeRef.current, codigos: updated });
    setResult(r => ({ tipo: 'ok', n: (r?.n ?? 0) + 1, texto: `${updated.length}ª peça contada`, codigo: code }));
    beep('ok');
  }, []);

  function changeScope(e: string) {
    setScope(e);
    saveDraft({ escopo: e, codigos: codes });
  }

  async function restart() {
    if (codes.length) {
      const { confirmed } = await confirmDialog({
        message: 'Começar de novo?',
        detail: `As ${plural(codes.length, 'etiqueta bipada', 'etiquetas bipadas')} saem da lista.`,
        confirmLabel: 'Recomeçar',
      });
      if (!confirmed) return;
    }
    setCodes([]);
    setSummary(null);
    setNotice(null);
    saveDraft({ escopo: scope, codigos: [] });
  }

  /** `depois`: o aviso de uma ação que acabou de dar certo, mostrado com o resultado novo. */
  async function check(after: { tipo: 'ok' | 'erro'; texto: string } | null = null) {
    setBusy(true);
    setNotice(null);
    // A ação já mudou o estoque: se a conferência falhar, não some o que aconteceu.
    const failWith = (error: string) =>
      after ? `${after.texto} ${error} A lista abaixo pode estar desatualizada.` : error;
    try {
      const { res, data } = await callApi<Summary>('/api/painel/pecas/inventario', {
        method: 'POST',
        body: { codigos: codes, skus: scope ? [scope] : [] },
      });
      if (!res.ok) {
        setNotice({ tipo: 'erro', texto: failWith(data.error ?? 'Não foi possível conferir.') });
        return;
      }
      setSummary(data as Summary);
      setNotice(after);
    } catch {
      setNotice({ tipo: 'erro', texto: failWith('Sem conexão. O bipado continua salvo; tente de novo.') });
    } finally {
      setBusy(false);
    }
  }

  async function markMissing() {
    if (!summary?.faltando.length) return;
    const n = summary.faltando.length;
    const { confirmed } = await confirmDialog({
      message: `Dar ${plural(n, 'peça', 'peças')} como ${n === 1 ? 'perdida' : 'perdidas'}?`,
      detail: 'Se aparecerem depois, dá para voltar ao estoque.',
      confirmLabel: 'Dar baixa',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const r = await inBatches(
        '/api/painel/pecas/perdidas',
        summary.faltando.map(p => p.codigo),
      );
      if (!r.feitos.length) {
        setNotice({ tipo: 'erro', texto: r.erros.join(' ') || 'Não foi possível dar baixa.' });
        return;
      }
      const doneCount = r.feitos.length;
      const ok = `${plural(doneCount, 'peça saiu', 'peças saíram')} como ${doneCount === 1 ? 'perdida' : 'perdidas'}.`;
      // Confere de novo: as que falharam continuam em "Não apareceram".
      await check(r.falharam.length ? { tipo: 'erro', texto: `${ok} ${failureNotice(r)}` } : { tipo: 'ok', texto: ok });
    } catch {
      setNotice({ tipo: 'erro', texto: 'Sem conexão. Confira de novo antes de repetir.' });
    } finally {
      setBusy(false);
    }
  }

  async function returnToStock(pieces: Piece[]) {
    setBusy(true);
    try {
      const r = await inBatches(
        '/api/painel/pecas/desfazer',
        pieces.map(p => p.codigo),
      );
      if (!r.feitos.length) {
        setNotice({ tipo: 'erro', texto: r.erros.join(' ') || 'Não foi possível devolver ao estoque.' });
        return;
      }
      const ok = `${plural(r.feitos.length, 'peça voltou', 'peças voltaram')} ao estoque.`;
      await check(r.falharam.length ? { tipo: 'erro', texto: `${ok} ${failureNotice(r)}` } : { tipo: 'ok', texto: ok });
    } catch {
      setNotice({ tipo: 'erro', texto: 'Sem conexão. Tente de novo.' });
    } finally {
      setBusy(false);
    }
  }

  const found = summary?.foraDoLugar.filter(p => p.status === 'saida' && p.saida?.motivo === 'perdida') ?? [];
  const otherMisplaced = summary?.foraDoLugar.filter(p => !found.includes(p)) ?? [];
  const allGood =
    summary &&
    !summary.faltando.length &&
    !summary.foraDoLugar.length &&
    !summary.desconhecidos.length &&
    !summary.semEtiqueta.length;

  if (summary) {
    return (
      <div className="flex flex-col gap-4">
        {notice && <Notice {...notice} />}
        {allGood && (
          <div className="leitor-pop flex flex-col items-center gap-3 rounded-2xl bg-emerald-50 px-5 py-8 text-center dark:bg-emerald-950/40">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={28} />
            </span>
            <p className="font-display text-[20px] leading-tight text-emerald-900 dark:text-emerald-100">Tudo certo</p>
            <p className="text-[15.5px] text-emerald-800 dark:text-emerald-200">
              {plural(summary.lidas, 'peça conferida', 'peças conferidas')}, nada faltando.
            </p>
          </div>
        )}

        {summary.faltando.length > 0 && (
          <Block
            tom="erro"
            titulo={`Não ${summary.faltando.length === 1 ? 'apareceu' : 'apareceram'}: ${plural(summary.faltando.length, 'peça', 'peças')}`}
            texto="Não foram bipadas. Procure mais uma vez antes de dar baixa."
          >
            <PieceList pecas={summary.faltando} />
            <button type="button" onClick={markMissing} disabled={busy} className={`${primaryButton} mt-3 w-full`}>
              Dar baixa {summary.faltando.length === 1 ? 'na peça perdida' : `nas ${summary.faltando.length} perdidas`}
            </button>
          </Block>
        )}

        {found.length > 0 && (
          <Block
            tom="ok"
            titulo={`${found.length === 1 ? 'Apareceu' : 'Apareceram'}: ${plural(found.length, 'peça', 'peças')}`}
            texto="Estavam marcadas como perdidas."
          >
            <PieceList pecas={found} />
            <button
              type="button"
              onClick={() => returnToStock(found)}
              disabled={busy}
              className={`${primaryButton} mt-3 w-full`}
            >
              Voltar ao estoque
            </button>
          </Block>
        )}

        {otherMisplaced.length > 0 && (
          <Block
            tom="atencao"
            titulo={`Fora do lugar: ${plural(otherMisplaced.length, 'peça', 'peças')}`}
            texto="O sistema diz que já saíram. Confira cada uma."
          >
            <PieceList pecas={otherMisplaced} detalhe={p => STATUS_LABEL[p.status]} />
          </Block>
        )}

        {summary.desconhecidos.length > 0 && (
          <Block
            tom="atencao"
            titulo={`Etiquetas desconhecidas: ${summary.desconhecidos.length}`}
            texto="Troque a etiqueta destas peças."
          >
            <div className="flex flex-wrap gap-1.5">
              {summary.desconhecidos.map(c => (
                <span key={c} className="rounded-md bg-warm px-2 py-1 font-mono text-[15px] tracking-wide text-ink">
                  {readableCode(c)}
                </span>
              ))}
            </div>
          </Block>
        )}

        {summary.semEtiqueta.length > 0 && (
          <Block tom="info" titulo="Ainda sem etiqueta" texto="Faltam etiquetas nestas peças.">
            <ul className="divide-y divide-mist">
              {summary.semEtiqueta.map(s => {
                const { tamanho, resto } = variantParts(s.variacao);
                return (
                  <li key={s.sku} className="flex items-center gap-3 py-3">
                    <ProductPhoto
                      productId={s.sku.slice(0, s.sku.lastIndexOf('_'))}
                      nome={s.produto}
                      detalhe={s.variacao}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-[15.5px] leading-tight font-semibold text-ink">
                        {s.produto}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[15px] text-mid sm:text-[13.5px]">
                        <SizeBadge tamanho={tamanho} />
                        {resto}
                      </span>
                      <span className="mt-0.5 block text-[15px] font-semibold text-ink sm:text-[13.5px]">
                        {plural(s.quantidade, 'sem etiqueta', 'sem etiqueta')}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onEtiquetar(s.sku, s.quantidade)}
                      className="inline-flex h-12 shrink-0 items-center rounded-full bg-ink px-4 text-[15px] font-semibold text-paper active:scale-[.97]"
                    >
                      Etiquetar
                    </button>
                  </li>
                );
              })}
            </ul>
          </Block>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => setSummary(null)}
            disabled={busy}
            className={`${secondaryButton} flex-1`}
          >
            Continuar bipando
          </button>
          <button type="button" onClick={restart} disabled={busy} className={secondaryButton}>
            Começar de novo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-24 lg:pb-0">
      <section className={boxClass}>
        <h2 className={stepTitle}>O que vai conferir?</h2>
        <div role="radiogroup" aria-label="O que vai conferir" className="mt-3 grid grid-cols-2 gap-2">
          {[
            { ativo: !scope, icone: <IconStore size={22} />, titulo: 'A loja toda', onClick: () => changeScope('') },
            {
              ativo: !!scope,
              icone: <IconSearch size={22} />,
              titulo: 'Uma peça só',
              onClick: () => setChoosing(true),
            },
          ].map(o => (
            <button
              key={o.titulo}
              type="button"
              role="radio"
              aria-checked={o.ativo}
              onClick={o.onClick}
              className={`flex h-[4.5rem] flex-col items-center justify-center gap-1 rounded-2xl border-2 text-[15.5px] font-semibold transition-[background-color,border-color,color,scale] active:scale-[.98] ${o.ativo ? 'border-ink bg-ink text-paper' : 'border-mist bg-paper text-ink'}`}
            >
              {o.icone}
              {o.titulo}
            </button>
          ))}
        </div>
        {chosen && (
          <div className="leitor-pop mt-3 flex flex-col gap-2">
            <VariantCard item={chosen} ativo />
            <button
              type="button"
              onClick={() => setChoosing(true)}
              className="border border-mist h-12 rounded-full text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
            >
              Trocar de peça
            </button>
          </div>
        )}
      </section>
      {choosing && (
        <ChooseVariant
          itens={sorted}
          titulo="Qual peça vai conferir?"
          onEscolher={changeScope}
          onFechar={() => setChoosing(false)}
        />
      )}

      <LabelScanner onCodigo={onRead} pausado={busy} retorno={result} />

      <div className={`${boxClass} flex items-center gap-4`}>
        <div className="flex h-20 min-w-20 items-center justify-center rounded-2xl bg-ink px-3">
          <p key={codes.length} className="font-display tabular-nums leitor-pop text-4xl text-paper" aria-live="polite">
            {codes.length}
          </p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold text-ink">
            {codes.length === 1 ? 'etiqueta bipada' : 'etiquetas bipadas'}
          </p>
          <p className="mt-0.5 text-[15px] text-mid sm:text-[14.5px]">Bipe as peças uma por uma.</p>
        </div>
      </div>

      {notice && <Notice {...notice} />}

      {codes.length > 0 && (
        <button
          type="button"
          onClick={restart}
          disabled={busy}
          className="self-center px-3 py-2 text-[15px] font-semibold text-mid underline underline-offset-4 sm:text-[14.5px]"
        >
          Começar de novo
        </button>
      )}

      <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <button type="button" onClick={() => check()} disabled={busy} className={`${primaryButton} w-full`}>
          <IconListCheck size={18} />
          {busy ? 'Conferindo…' : 'Terminei, conferir'}
        </button>
      </div>
    </div>
  );
}

const BLOCK_TONES = {
  erro: { icone: IconAlert, cor: 'bg-red-600' },
  ok: { icone: IconCheck, cor: 'bg-emerald-600' },
  atencao: { icone: IconAlert, cor: 'bg-amber-500' },
  info: { icone: IconInfo, cor: 'bg-ink' },
} as const;

function Block({
  tom,
  titulo,
  texto,
  children,
}: {
  tom: keyof typeof BLOCK_TONES;
  titulo: string;
  texto: string;
  children: React.ReactNode;
}) {
  const { icone: BlockIcon, cor } = BLOCK_TONES[tom];
  return (
    <section className={boxClass}>
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${cor}`}>
          <BlockIcon size={20} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[20px] leading-tight text-ink">{titulo}</h2>
          <p className="mt-1 text-[15px] leading-snug text-mid">{texto}</p>
        </div>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function PieceList({ pecas, detalhe }: { pecas: Piece[]; detalhe?: (p: Piece) => string }) {
  return (
    <ul className="max-h-80 divide-y divide-mist overflow-y-auto">
      {pecas.map(p => (
        <PieceRow key={p.codigo} peca={p} detalhe={detalhe?.(p)} />
      ))}
    </ul>
  );
}
