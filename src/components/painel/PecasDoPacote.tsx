'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { LeitorEtiqueta, type RetornoLeitura } from '@/components/painel/LeitorEtiqueta';
import { Aviso, FotoProduto } from '@/components/painel/pecas/PecasUi';
import { IconBox, IconCamera, IconCheck, IconX } from '@/components/ui/Icon';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { bipe } from '@/lib/inventory/bipe';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { codigoLegivel, type Peca } from '@/lib/inventory/pecas';
import { callApi } from '@/lib/platform/callApi';
import type { Order } from '@/types';

const EMBALANDO = new Set(['paid', 'preparing']);

/**
 * Conferência do pacote pelas etiquetas: bipa cada peça antes de fechar a
 * caixa e o painel recusa tamanho ou cor errados e peça a mais. Opcional;
 * peças sem etiqueta seguem sem conferência.
 */
export function PecasDoPacote({ order }: { order: Pick<Order, 'id' | 'status' | 'items'> }) {
  const [pecas, setPecas] = useState<Peca[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [retorno, setRetorno] = useState<RetornoLeitura | null>(null);
  const embalando = EMBALANDO.has(order.status);

  // Antes, falha ao carregar deixava o card mudo, como se nada tivesse sido
  // bipado. Agora mostra o erro e um botão pra tentar de novo.
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    callApi<{ pecas: Peca[] }>(`/api/painel/pecas?pedido=${encodeURIComponent(order.id)}`)
      .then(({ res, data }) => {
        if (!vivo) return;
        if (res.ok) {
          setPecas(data.pecas ?? []);
          setErroCarga(null);
        } else setErroCarga(data.error ?? 'Não foi possível carregar as peças deste pedido.');
      })
      .catch(() => {
        if (vivo) setErroCarga('Sem conexão. Não foi possível carregar as peças deste pedido.');
      });
    return () => {
      vivo = false;
    };
  }, [order.id, tentativa]);

  // Uma linha por variação do pacote, com a fronha trocada separada.
  const linhas = useMemo(
    () =>
      expandStockLines(order.items).map(l => {
        const item = order.items.find(i => i.sku === l.sku);
        const nome = item ? item.productName : 'Fronha trocada';
        const detalhe = item ? variantLabel(item.variant) : (order.items.find(i => i.swapSku === l.sku)?.note ?? '');
        const productId = item?.productId ?? l.sku.slice(0, l.sku.lastIndexOf('_'));
        const bipadas = (pecas ?? []).filter(p => p.sku === l.sku).length;
        return { ...l, nome, detalhe, bipadas, productId, image: item?.image };
      }),
    [order.items, pecas],
  );
  const total = linhas.reduce((n, l) => n + l.quantity, 0);
  const bipadas = pecas?.length ?? 0;
  const completo = total > 0 && linhas.every(l => l.bipadas >= l.quantity);

  /** `curto`: o que aparece em cima do código, na câmera; `codigo`: de qual etiqueta é. */
  const sinal = useCallback((tipo: 'ok' | 'erro', texto: string, curto = texto, codigo?: string) => {
    bipe(tipo);
    setRetorno(r => ({ tipo, n: (r?.n ?? 0) + 1, texto: curto, codigo }));
    setAviso({ tipo, texto });
  }, []);

  const aoLer = useCallback(
    async (codigo: string) => {
      try {
        const { res, data } = await callApi<{ peca: Peca }>('/api/painel/pecas/pedido', {
          method: 'POST',
          body: { orderId: order.id, codigo, acao: 'ligar' },
        });
        if (!res.ok || !data.peca) {
          sinal('erro', data.error ?? 'Não foi possível conferir a peça.', undefined, codigo);
          return;
        }
        const peca = data.peca;
        setPecas(l => [...(l ?? []).filter(p => p.codigo !== peca.codigo), peca]);
        sinal('ok', `Certa: ${peca.produto} · ${peca.variacao}`, `${peca.produto} · ${peca.variacao}`, codigo);
      } catch {
        sinal('erro', 'Sem conexão. Bipe de novo.', 'Sem conexão', codigo);
      }
    },
    [order.id, sinal],
  );

  async function soltar(codigo: string) {
    try {
      const { res, data } = await callApi('/api/painel/pecas/pedido', {
        method: 'POST',
        body: { orderId: order.id, codigo, acao: 'soltar' },
      });
      if (!res.ok) {
        setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível tirar a peça.' });
        return;
      }
      setPecas(l => (l ?? []).filter(p => p.codigo !== codigo));
      setAviso(null);
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente de novo.' });
    }
  }

  // Pedido que já saiu sem peças bipadas: nada a mostrar.
  if (!embalando && !bipadas && !erroCarga) return null;

  return (
    <section className="border border-mist bg-paper overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
        <IconBox size={16} className="shrink-0 text-clay" />
        <h2 className="flex-1 font-sans text-[15px] font-semibold text-ink">Conferir o pacote</h2>
        {pecas && (
          <span className={`text-[15px] font-semibold sm:text-[12px] ${completo ? 'text-emerald-700' : 'text-faint'}`}>
            {bipadas} de {total}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3 px-5 pt-2 pb-4">
        {total > 0 && (
          <div className="h-1.5 overflow-hidden rounded-full bg-warm" aria-hidden="true">
            {/* Barra cheia deslocada para a esquerda: anima só o translate,
                sem recalcular layout a cada bipe. */}
            <div
              className={`h-full w-full rounded-full transition-[translate,background-color] duration-300 ease-out ${completo ? 'bg-emerald-600' : 'bg-ink'}`}
              style={{ translate: `${Math.min(100, Math.round((bipadas / total) * 100)) - 100}% 0` }}
            />
          </div>
        )}
        {erroCarga && !pecas && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-[15px] text-red-900 sm:text-[13.5px] dark:bg-red-950/40 dark:text-red-200"
          >
            <p className="font-semibold">{erroCarga}</p>
            <p>Enquanto isso, não dá pra saber quais peças já foram bipadas.</p>
            <button
              type="button"
              onClick={() => {
                setErroCarga(null);
                setTentativa(n => n + 1);
              }}
              className="self-start rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-paper hover:bg-ink/85 sm:text-[13px]"
            >
              Tentar de novo
            </button>
          </div>
        )}
        {completo ? (
          <p className="leitor-pop flex items-center gap-2.5 rounded-xl bg-emerald-50 px-3.5 py-3 text-[15px] font-semibold text-emerald-900 sm:text-[13.5px] dark:bg-emerald-950/40 dark:text-emerald-200">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={13} />
            </span>
            Pacote conferido: todas as peças certas.
          </p>
        ) : (
          embalando && <p className="text-[15px] text-mid">Bipe cada peça antes de fechar a caixa.</p>
        )}

        <ul className="divide-y divide-mist">
          {linhas.map(l => (
            <li key={l.sku} className="flex items-center gap-3 py-3">
              <FotoProduto productId={l.productId} src={l.image || undefined} nome={l.nome} detalhe={l.detalhe} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[15px] leading-tight font-semibold text-ink">{l.nome}</span>
                <span className="mt-0.5 block truncate text-[15px] text-mid sm:text-[13.5px]">{l.detalhe}</span>
              </span>
              <span
                className={`tabular-nums flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-2 text-[15px] font-bold transition-colors sm:text-[14px] ${l.bipadas >= l.quantity ? 'bg-emerald-600 text-white' : 'bg-warm text-ink'}`}
                aria-label={l.bipadas >= l.quantity ? 'Conferida' : `${l.bipadas} de ${l.quantity}`}
              >
                {l.bipadas >= l.quantity ? <IconCheck size={18} /> : `${l.bipadas}/${l.quantity}`}
              </span>
            </li>
          ))}
        </ul>

        {bipadas > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pecas!.map(p => (
              <span
                key={p.codigo}
                className="inline-flex items-center gap-1 rounded-full bg-warm py-1 pr-1 pl-2.5 font-mono text-[13px] tracking-wide text-ink sm:text-[12px]"
              >
                {codigoLegivel(p.codigo)}
                {embalando && (
                  <button
                    type="button"
                    onClick={() => soltar(p.codigo)}
                    aria-label={`Tirar ${codigoLegivel(p.codigo)} do pacote`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-faint hover:bg-paper hover:text-ink"
                  >
                    <IconX size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {aviso && <Aviso key={retorno?.n} {...aviso} />}

        {/* Sem a lista carregada, bipar mostraria contagem errada. */}
        {embalando &&
          !completo &&
          !(erroCarga && !pecas) &&
          (aberto ? (
            <>
              <LeitorEtiqueta onCodigo={aoLer} retorno={retorno} />
              <button
                type="button"
                onClick={() => setAberto(false)}
                className="text-[15px] font-semibold text-faint underline underline-offset-2 sm:text-[12.5px]"
              >
                Fechar leitor
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setAberto(true)}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper transition-[background-color,scale] hover:bg-ink/85 active:scale-[.98] sm:text-[14px]"
            >
              <IconCamera size={18} />
              Bipar peças do pacote
            </button>
          ))}
      </div>
    </section>
  );
}
