'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { callApi } from '@/lib/callApi';
import { plural } from '@/lib/plural';
import { foldText } from '@/lib/text';
import { variantLabel } from '@/lib/variantLabel';
import { codigoLegivel, type Peca } from '@/lib/pecas';
import { desenharEtiqueta } from '@/lib/etiquetaPeca';
import { bluetoothDisponivel, impressoraConectada, imprimirEtiquetas } from '@/lib/niimbot';
import { useInventoryItems } from '@/components/painel/useInventoryItems';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconPrint, IconSearch } from '@/components/ui/Icon';
import { botaoPrincipal, botaoSecundario, caixa } from './estilos';
import { Aviso, partesVariacao, Pilulas, SeloTamanho } from './ui';

type Item = {
  id: string; productId: string; productName?: string; sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
};

/** Vem do inventário: etiquetar as peças dessa variação que estão sem etiqueta. */
export interface EtiquetarInicio { sku: string; quantidade: number; existente: boolean }

/** Entrada de peças com etiqueta, etiquetas do estoque atual e reimpressão. */
export function Etiquetar({ inicio }: { inicio?: EtiquetarInicio | null }) {
  const { items, loading, loadError } = useInventoryItems<Item>('pecas');
  const [busca, setBusca] = useState('');
  const [sku, setSku] = useState(inicio?.sku ?? '');
  const [quantidade, setQuantidade] = useState(inicio?.quantidade ?? 1);
  const [existente, setExistente] = useState(inicio?.existente ?? false);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [pecas, setPecas] = useState<Peca[]>([]);
  const [titulo, setTitulo] = useState('');

  const filtrados = useMemo(() => {
    const q = foldText(busca.trim());
    const lista = q ? items.filter(i => foldText(`${i.productName ?? ''} ${variantLabel(i.variant)}`).includes(q)) : items;
    return lista.slice(0, 40);
  }, [items, busca]);
  const escolhido = items.find(i => i.id === sku);

  async function gerar() {
    if (!escolhido) return;
    setGerando(true);
    setErro('');
    try {
      const { res, data } = await callApi<{ pecas: Peca[] }>('/api/painel/pecas/entrada', {
        method: 'POST', body: { sku: escolhido.id, quantidade, existente },
      });
      if (!res.ok || !data.pecas) { setErro(data.error ?? 'Não foi possível gerar as etiquetas.'); return; }
      setPecas(data.pecas);
      setTitulo(existente
        ? `${plural(data.pecas.length, 'etiqueta nova', 'etiquetas novas')} para peças que já estavam na loja`
        : `${plural(data.pecas.length, 'peça entrou', 'peças entraram')} no estoque`);
    } catch {
      setErro('Sem conexão. Nada foi criado; tente de novo.');
    } finally {
      setGerando(false);
    }
  }

  async function reimprimir() {
    if (!escolhido) return;
    setGerando(true);
    setErro('');
    try {
      const { res, data } = await callApi<{ pecas: Peca[] }>(`/api/painel/pecas?sku=${encodeURIComponent(escolhido.id)}`);
      if (!res.ok || !data.pecas) { setErro(data.error ?? 'Não foi possível buscar as etiquetas.'); return; }
      if (!data.pecas.length) { setErro('Nenhuma peça desta variação tem etiqueta ainda.'); return; }
      setPecas(data.pecas);
      setTitulo(`${plural(data.pecas.length, 'etiqueta', 'etiquetas')} desta variação no estoque`);
    } catch {
      setErro('Sem conexão. Tente de novo.');
    } finally {
      setGerando(false);
    }
  }

  if (loading) return <div className="skeleton h-72 rounded-2xl" />;
  if (loadError) return <PanelErrorState message="Não foi possível carregar o estoque." />;

  if (pecas.length) {
    return <Impressao pecas={pecas} titulo={titulo} onVoltar={() => setPecas([])} />;
  }

  const origens = [
    { existente: false, titulo: 'Chegaram agora.', texto: 'Soma no estoque.' },
    { existente: true, titulo: 'Já estavam na loja.', texto: 'Só etiqueta, o número não muda.' },
  ];

  return (
    <div className={`flex flex-col gap-4 ${escolhido ? 'pb-24 lg:pb-0' : ''}`}>
      <section className={caixa}>
        <label className="text-[13px] font-bold tracking-wide text-ink uppercase" htmlFor="busca-variacao">Qual peça?</label>
        <div className="relative mt-3">
          <IconSearch size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
          <input id="busca-variacao" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Nome, tamanho ou cor" type="search"
            className="border border-mist h-12 w-full rounded-xl bg-warm/60 pr-3 pl-10 text-[14.5px] text-ink placeholder:text-faint focus:border-ink focus:bg-paper focus:outline-none" />
        </div>
        <ul className="-mx-1 mt-3 flex max-h-80 flex-col gap-1.5 overflow-y-auto px-1 py-1">
          {filtrados.map(i => {
            const ativo = sku === i.id;
            const { tamanho, resto } = partesVariacao(variantLabel(i.variant));
            return (
              <li key={i.id}>
                <button type="button" onClick={() => setSku(i.id)} aria-pressed={ativo}
                  className={`border flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${ativo ? 'border-ink bg-ink text-paper shadow-md' : 'border-mist bg-paper hover:border-ink/30'}`}>
                  <SeloTamanho tamanho={tamanho} claro={ativo} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[14px] leading-tight font-semibold">{i.productName ?? i.productId}</span>
                    <span className={`mt-0.5 block truncate text-[12px] ${ativo ? 'text-paper/75' : 'text-faint'}`}>{resto}</span>
                  </span>
                  <span className={`tabular-nums shrink-0 text-[12px] ${ativo ? 'text-paper/75' : 'text-faint'}`}>{plural(i.quantity, 'peça', 'peças')}</span>
                </button>
              </li>
            );
          })}
          {!filtrados.length && <li className="px-1 py-4 text-center text-[13px] text-faint">Nada encontrado.</li>}
        </ul>
      </section>

      {escolhido && (
        <section className={`${caixa} leitor-pop flex flex-col gap-5`}>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[13px] font-bold tracking-wide text-ink uppercase">De onde vêm?</legend>
            <div className="grid grid-cols-2 gap-2">
              {origens.map(o => (
                <label key={String(o.existente)}
                  className="border border-mist flex cursor-pointer flex-col gap-1 rounded-xl p-3 transition-all has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-paper">
                  <input type="radio" name="origem" checked={existente === o.existente} onChange={() => setExistente(o.existente)} className="sr-only" />
                  <strong className="text-[13.5px] leading-tight">{o.titulo}</strong>
                  <span className="text-[12px] leading-snug opacity-75">{o.texto}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex items-center justify-between gap-3">
            <label htmlFor="qtd-etiquetas" className="text-[13px] font-bold tracking-wide text-ink uppercase">Quantas etiquetas</label>
            <div className="border border-mist flex items-center rounded-full">
              <button type="button" aria-label="Uma a menos" onClick={() => setQuantidade(q => Math.max(1, q - 1))}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[20px] text-mid hover:bg-warm hover:text-ink">−</button>
              <input id="qtd-etiquetas" type="number" inputMode="numeric" min={1} max={200} value={quantidade}
                onChange={e => setQuantidade(Math.max(1, Math.min(200, Math.floor(Number(e.target.value) || 1))))}
                className="tabular-nums h-11 w-14 [appearance:textfield] bg-transparent text-center text-[17px] font-semibold text-ink focus:outline-none [&::-webkit-inner-spin-button]:appearance-none" />
              <button type="button" aria-label="Uma a mais" onClick={() => setQuantidade(q => Math.min(200, q + 1))}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[20px] text-mid hover:bg-warm hover:text-ink">+</button>
            </div>
          </div>

          {erro && <Aviso tipo="erro" texto={erro} />}

          <button type="button" onClick={reimprimir} disabled={gerando}
            className="self-center text-[13px] font-semibold text-mid underline underline-offset-4 hover:text-ink disabled:opacity-50">
            Reimprimir as etiquetas que já existem
          </button>
        </section>
      )}

      {escolhido && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button type="button" onClick={gerar} disabled={gerando} className={`${botaoPrincipal} w-full`}>
            {gerando ? 'Gerando…' : `Gerar ${plural(quantidade, 'etiqueta', 'etiquetas')}`}
          </button>
        </div>
      )}
    </div>
  );
}

const TONS = [
  { valor: 3, nome: 'Claro' },
  { valor: 4, nome: 'Normal' },
  { valor: 5, nome: 'Escuro' },
] as const;
const TOM_CHAVE = 'etiquetas-tom';

function lerTom(): number {
  try { return Number(localStorage.getItem(TOM_CHAVE)) || 4; } catch { return 4; }
}

function Impressao({ pecas, titulo, onVoltar }: { pecas: Peca[]; titulo: string; onVoltar: () => void }) {
  const [imagens, setImagens] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [imprimindo, setImprimindo] = useState(false);
  const [paraSistema, setParaSistema] = useState<number[] | null>(null);
  // Este bloco só aparece depois de gerar as etiquetas, já no navegador:
  // dá para ler o tom salvo e o Bluetooth direto na primeira renderização.
  const [tom, setTom] = useState(lerTom);
  const [bluetooth] = useState(bluetoothDisponivel);
  const [conectada, setConectada] = useState(impressoraConectada);
  const canvases = useRef<HTMLCanvasElement[]>([]);

  useEffect(() => {
    canvases.current = pecas.map(p => desenharEtiqueta(document.createElement('canvas'), p));
    setImagens(canvases.current.map(c => c.toDataURL('image/png')));
  }, [pecas]);

  function escolherTom(v: number) {
    setTom(v);
    try { localStorage.setItem(TOM_CHAVE, String(v)); } catch { /* só preferência */ }
  }

  async function naB1(indices: number[]) {
    setImprimindo(true);
    setStatus('Conectando à impressora…');
    try {
      const lista = indices.map(i => canvases.current[i]);
      await imprimirEtiquetas(lista, n => setStatus(`Imprimindo ${n} de ${lista.length}…`), tom);
      setConectada(impressoraConectada());
      setStatus(`Pronto: ${plural(lista.length, 'etiqueta impressa', 'etiquetas impressas')}.`);
    } catch (err) {
      const nome = err instanceof Error ? err.name : '';
      setConectada(impressoraConectada());
      setStatus(nome === 'NotFoundError'
        ? 'Nenhuma impressora escolhida. Ligue a B1 e tente de novo.'
        : 'A impressora não respondeu. Confira se está ligada, com papel e perto do celular, e tente de novo.');
    } finally {
      setImprimindo(false);
    }
  }

  function pelaImpressaoDoCelular(indices: number[]) {
    setParaSistema(indices);
    document.body.classList.add('imprimindo-etiquetas');
    const fim = () => {
      document.body.classList.remove('imprimindo-etiquetas');
      setParaSistema(null);
      window.removeEventListener('afterprint', fim);
    };
    window.addEventListener('afterprint', fim);
    // Espera o React pôr as imagens no body antes de abrir a impressão.
    setTimeout(() => window.print(), 50);
  }

  const todas = pecas.map((_, i) => i);
  const imprimir = (indices: number[]) => (bluetooth ? naB1(indices) : pelaImpressaoDoCelular(indices));

  const erroImpressao = status.startsWith('Nenhuma') || status.startsWith('A impressora');
  return (
    <div className="flex flex-col gap-4">
      <div className={caixa}>
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-paper"><IconPrint size={20} /></span>
          <div className="min-w-0">
            <p className="font-display text-[17px] leading-tight text-ink">{titulo}</p>
            <p className="mt-1 text-[12.5px] leading-snug text-faint">Cole cada etiqueta na embalagem da peça certa: o nome e a variação estão impressos nela.</p>
          </div>
        </div>

        {bluetooth && (
          <div className="mt-5">
            <p className="mb-2 text-[12px] font-semibold tracking-wide text-faint uppercase">Tom da impressão</p>
            <Pilulas rotulo="Tom da impressão" opcoes={TONS.map(t => ({ valor: String(t.valor), nome: t.nome }))}
              valor={String(tom)} onChange={v => escolherTom(Number(v))} />
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {bluetooth && (
            <button type="button" onClick={() => naB1(todas)} disabled={imprimindo || !imagens.length} className={`${botaoPrincipal} flex-1`}>
              <IconPrint size={18} />
              {pecas.length === 1 ? 'Imprimir na B1' : `Imprimir as ${pecas.length} na B1`}
            </button>
          )}
          <button type="button" onClick={() => pelaImpressaoDoCelular(todas)} disabled={imprimindo || !imagens.length}
            className={bluetooth ? botaoSecundario : `${botaoPrincipal} flex-1`}>
            {bluetooth ? 'Outra impressora' : 'Imprimir'}
          </button>
        </div>
        {conectada && !status && (
          <p className="mt-3 flex items-center gap-2 text-[12.5px] text-faint">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />Conectada: {conectada}
          </p>
        )}
        {status && (
          <div className="mt-3">
            {imprimindo
              ? <p role="status" className="flex items-center gap-2 text-[13px] font-medium text-mid"><span className="h-2 w-2 animate-pulse rounded-full bg-ink" />{status}</p>
              : <Aviso tipo={erroImpressao ? 'erro' : 'ok'} texto={status} />}
          </div>
        )}
        {!bluetooth && (
          <p className="mt-3 text-[12.5px] text-faint">Para imprimir direto na B1 pelo Bluetooth, abra o painel no Chrome do celular Android.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {imagens.map((src, i) => (
          <div key={pecas[i].codigo} className="flex flex-col gap-1.5">
            <img src={src} alt={`Etiqueta ${codigoLegivel(pecas[i].codigo)}`}
              className="border border-mist bg-white w-full rounded-xl p-1.5 shadow-sm" />
            {pecas.length > 1 && (
              <button type="button" onClick={() => imprimir([i])} disabled={imprimindo}
                className="border border-mist h-9 rounded-full text-[12px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink disabled:opacity-50">
                Imprimir só esta
              </button>
            )}
          </div>
        ))}
      </div>

      <button type="button" onClick={onVoltar} className={botaoSecundario}>Etiquetar outras peças</button>

      {paraSistema && createPortal(
        <div className="etiquetas-impressao">
          {paraSistema.map(i => <img key={pecas[i].codigo} src={imagens[i]} alt="" />)}
        </div>,
        document.body,
      )}
    </div>
  );
}
