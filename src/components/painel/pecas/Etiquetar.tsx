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
import { IconCheck, IconPrint, IconSearch } from '@/components/ui/Icon';
import { botaoPrincipal, botaoSecundario, caixa, tituloPasso } from './estilos';
import { Aviso, FotoProduto, partesVariacao, Pilulas, SeloTamanho } from './ui';

type Item = {
  id: string; productId: string; productName?: string; sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number; productImage?: string;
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
        ? `${plural(data.pecas.length, 'etiqueta pronta', 'etiquetas prontas')}`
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
      setTitulo(`${plural(data.pecas.length, 'etiqueta pronta', 'etiquetas prontas')}`);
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
    { existente: false, titulo: 'Sim, chegaram agora', texto: 'Somam no estoque' },
    { existente: true, titulo: 'Não, já estavam na loja', texto: 'Só ganham etiqueta' },
  ];

  return (
    <div className={`flex flex-col gap-4 ${escolhido ? 'pb-28 lg:pb-0' : ''}`}>
      <section className={caixa}>
        <Passo n={1}>
          <label htmlFor="busca-variacao">Qual peça?</label>
        </Passo>
        {escolhido ? (
          <div className="mt-4 flex flex-col gap-3">
            <CartaoVariacao item={escolhido} ativo />
            <button type="button" onClick={() => setSku('')}
              className="border border-mist h-12 rounded-full text-[15px] font-semibold text-ink transition-colors hover:bg-warm">
              Trocar de peça
            </button>
          </div>
        ) : (
          <>
            <div className="relative mt-4">
              <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint" />
              <input id="busca-variacao" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar pelo nome" type="search"
                className="border border-mist h-14 w-full rounded-2xl bg-warm/60 pr-4 pl-12 text-[16px] text-ink placeholder:text-faint focus:border-ink focus:bg-paper focus:outline-none" />
            </div>
            <ul className="-mx-1 mt-3 flex max-h-[28rem] flex-col gap-2 overflow-y-auto px-1 py-1">
              {filtrados.map(i => (
                <li key={i.id}><CartaoVariacao item={i} onEscolher={() => setSku(i.id)} /></li>
              ))}
              {!filtrados.length && <li className="px-1 py-6 text-center text-[15px] text-faint">Nenhuma peça com esse nome.</li>}
            </ul>
          </>
        )}
      </section>

      {escolhido && (
        <section className={`${caixa} leitor-pop`}>
          <fieldset>
            <legend className="contents"><Passo n={2}>Essas peças são novas?</Passo></legend>
            <div className="mt-4 grid gap-2">
              {origens.map(o => (
                <label key={String(o.existente)}
                  className="border-mist flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition-all has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-paper">
                  <input type="radio" name="origem" checked={existente === o.existente} onChange={() => setExistente(o.existente)} className="peer sr-only" />
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-current">
                    <span className={`h-3 w-3 rounded-full bg-current ${existente === o.existente ? '' : 'opacity-0'}`} />
                  </span>
                  <span>
                    <strong className="block text-[16px] leading-tight">{o.titulo}</strong>
                    <span className="mt-0.5 block text-[14px] opacity-75">{o.texto}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>
      )}

      {escolhido && (
        <section className={`${caixa} leitor-pop flex flex-col gap-4`}>
          <Passo n={3}><label htmlFor="qtd-etiquetas">Quantas etiquetas</label></Passo>
          <div className="flex items-center justify-center gap-3">
            <button type="button" aria-label="Uma a menos" onClick={() => setQuantidade(q => Math.max(1, q - 1))}
              className="border-mist flex h-16 w-16 items-center justify-center rounded-full border-2 text-[28px] text-ink active:scale-95">−</button>
            <input id="qtd-etiquetas" type="number" inputMode="numeric" min={1} max={200} value={quantidade}
              onChange={e => setQuantidade(Math.max(1, Math.min(200, Math.floor(Number(e.target.value) || 1))))}
              className="font-display tabular-nums h-16 w-24 [appearance:textfield] rounded-2xl bg-warm text-center !text-[32px] text-ink focus:outline-none [&::-webkit-inner-spin-button]:appearance-none" />
            <button type="button" aria-label="Uma a mais" onClick={() => setQuantidade(q => Math.min(200, q + 1))}
              className="border-mist flex h-16 w-16 items-center justify-center rounded-full border-2 text-[28px] text-ink active:scale-95">+</button>
          </div>
        </section>
      )}

      {erro && <Aviso tipo="erro" texto={erro} />}

      {escolhido && (
        <button type="button" onClick={reimprimir} disabled={gerando}
          className="self-center px-3 py-2 text-[14.5px] font-semibold text-mid underline underline-offset-4 hover:text-ink disabled:opacity-50">
          Imprimir de novo as etiquetas desta peça
        </button>
      )}

      {escolhido && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button type="button" onClick={gerar} disabled={gerando} className={`${botaoPrincipal} w-full`}>
            <IconPrint size={20} />
            {gerando ? 'Gerando…' : `Gerar ${plural(quantidade, 'etiqueta', 'etiquetas')}`}
          </button>
        </div>
      )}
    </div>
  );
}

/** Número do passo num círculo e a pergunta ao lado. */
function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[15px] font-bold text-paper">{n}</span>
      <span className={tituloPasso}>{children}</span>
    </div>
  );
}

/** Uma variação: foto (toque amplia), nome, tamanho, cor e quantas há. */
function CartaoVariacao({ item, ativo = false, onEscolher }: { item: Item; ativo?: boolean; onEscolher?: () => void }) {
  const nome = item.productName ?? item.productId;
  const variacao = variantLabel(item.variant);
  const { tamanho, resto } = partesVariacao(variacao);
  return (
    <div className={`flex items-center gap-3 rounded-2xl border-2 p-2.5 transition-all ${ativo ? 'border-ink bg-warm' : 'border-mist bg-paper'}`}>
      <FotoProduto src={item.productImage ?? ''} nome={nome} detalhe={variacao} tamanho="lg" />
      <button type="button" onClick={onEscolher} disabled={!onEscolher} aria-pressed={ativo}
        className="flex min-w-0 flex-1 flex-col items-start gap-1.5 self-stretch py-1 text-left disabled:cursor-default">
        <span className="line-clamp-2 text-[15.5px] leading-tight font-semibold text-ink">{nome}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] text-mid">
          <SeloTamanho tamanho={tamanho} />
          {resto}
        </span>
        <span className="tabular-nums text-[13px] text-faint">{plural(item.quantity, 'peça no estoque', 'peças no estoque')}</span>
      </button>
      {ativo && <span className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper"><IconCheck size={16} /></span>}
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
  const [verTom, setVerTom] = useState(false);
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
        : 'A impressora não respondeu. Veja se está ligada e perto do celular.');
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
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"><IconCheck size={24} /></span>
          <div className="min-w-0">
            <p className="font-display text-[20px] leading-tight text-ink">{titulo}</p>
            <p className="mt-1 text-[15px] leading-snug text-mid">Agora é só imprimir e colar cada etiqueta na sua peça.</p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {bluetooth && (
            <button type="button" onClick={() => naB1(todas)} disabled={imprimindo || !imagens.length} className={`${botaoPrincipal} flex-1`}>
              <IconPrint size={20} />
              {pecas.length === 1 ? 'Imprimir na B1' : `Imprimir as ${pecas.length} na B1`}
            </button>
          )}
          <button type="button" onClick={() => pelaImpressaoDoCelular(todas)} disabled={imprimindo || !imagens.length}
            className={bluetooth ? botaoSecundario : `${botaoPrincipal} flex-1`}>
            {bluetooth ? 'Outra impressora' : 'Imprimir'}
          </button>
        </div>
        {bluetooth && (verTom ? (
          <div className="mt-4">
            <p className="mb-2 text-[15px] font-semibold text-ink">Cor da impressão</p>
            <Pilulas rotulo="Cor da impressão" opcoes={TONS.map(t => ({ valor: String(t.valor), nome: t.nome }))}
              valor={String(tom)} onChange={v => escolherTom(Number(v))} />
          </div>
        ) : (
          <button type="button" onClick={() => setVerTom(true)}
            className="mt-3 w-full py-2 text-center text-[14.5px] font-semibold text-mid underline underline-offset-4 hover:text-ink">
            Saiu fraca ou borrada?
          </button>
        ))}
        {conectada && !status && (
          <p className="mt-3 flex items-center gap-2 text-[14px] text-mid">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />Conectada: {conectada}
          </p>
        )}
        {status && (
          <div className="mt-3">
            {imprimindo
              ? <p role="status" className="flex items-center gap-2 text-[15.5px] font-semibold text-ink"><span className="h-2 w-2 animate-pulse rounded-full bg-ink" />{status}</p>
              : <Aviso tipo={erroImpressao ? 'erro' : 'ok'} texto={status} />}
          </div>
        )}
        {!bluetooth && (
          <p className="mt-3 text-[14px] text-mid">Para usar a impressora B1, abra no Chrome do celular.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {imagens.map((src, i) => (
          <div key={pecas[i].codigo} className="flex flex-col gap-1.5">
            <img src={src} alt={`Etiqueta ${codigoLegivel(pecas[i].codigo)}`}
              className="border border-mist bg-white w-full rounded-xl p-1.5 shadow-sm" />
            {pecas.length > 1 && (
              <button type="button" onClick={() => imprimir([i])} disabled={imprimindo}
                className="border border-mist h-11 rounded-full text-[14px] font-semibold text-ink transition-colors hover:bg-warm hover:text-ink disabled:opacity-50">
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
