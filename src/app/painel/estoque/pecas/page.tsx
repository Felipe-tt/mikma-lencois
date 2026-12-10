'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { callApi } from '@/lib/callApi';
import { plural } from '@/lib/plural';
import { foldText } from '@/lib/text';
import { variantLabel } from '@/lib/variantLabel';
import { codigoLegivel, MOTIVO_SAIDA_LABEL, type Peca } from '@/lib/pecas';
import { desenharEtiqueta } from '@/lib/etiquetaPeca';
import { bluetoothDisponivel, imprimirEtiquetas } from '@/lib/niimbot';
import { useInventoryItems } from '@/components/painel/useInventoryItems';
import { LeitorEtiqueta } from '@/components/painel/LeitorEtiqueta';
import { PanelErrorState } from '@/components/painel/PanelErrorState';

type Item = {
  id: string; productId: string; productName?: string; sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
};
type Motivo = 'balcao' | 'defeito' | 'brinde';

const STATUS_LABEL: Record<Peca['status'], string> = {
  estoque: 'no estoque',
  pedido: 'separada para um pedido',
  saida: 'já saiu do estoque',
};

const botao = 'inline-flex h-11 items-center justify-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold transition-colors disabled:opacity-50';
const botaoPrincipal = `${botao} bg-ink text-paper hover:bg-ink/80`;
const botaoSecundario = `${botao} border border-mist bg-white text-ink hover:bg-warm dark:bg-warm`;

export default function PecasPage() {
  const [aba, setAba] = useState<'bipar' | 'etiquetar'>('bipar');
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5">
        <Link href="/painel/estoque" className="text-[12.5px] font-semibold text-faint hover:text-ink">Voltar ao estoque</Link>
        <h1 className="font-display mt-1 text-2xl font-normal text-ink">Etiquetas das peças</h1>
        <p className="mt-1 text-[13px] text-faint">
          Cada peça tem um QR só dela. Bipe para dar baixa no balcão; etiquete o que chega e o que já está na loja.
        </p>
      </div>
      <div role="tablist" className="border border-mist bg-white mb-5 grid grid-cols-2 divide-x divide-mist overflow-hidden rounded-xl text-[13px] font-semibold dark:bg-warm">
        {(['bipar', 'etiquetar'] as const).map(a => (
          <button key={a} role="tab" aria-selected={aba === a} onClick={() => setAba(a)}
            className={`py-2.5 ${aba === a ? 'bg-ink text-paper' : 'text-mid hover:bg-warm'}`}>
            {a === 'bipar' ? 'Bipar saída' : 'Etiquetar peças'}
          </button>
        ))}
      </div>
      {aba === 'bipar' ? <Bipar /> : <Etiquetar />}
    </div>
  );
}

/* ── Bipar: saída pelo leitor ─────────────────────────────────────────── */

function Bipar() {
  const [motivo, setMotivo] = useState<Motivo>('balcao');
  const [lidas, setLidas] = useState<Peca[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feita, setFeita] = useState<{ codigos: string[]; texto: string } | null>(null);
  const lidasRef = useRef(lidas);
  useEffect(() => { lidasRef.current = lidas; }, [lidas]);

  const aoLer = useCallback(async (codigo: string) => {
    if (lidasRef.current.some(p => p.codigo === codigo)) {
      setAviso({ tipo: 'erro', texto: `${codigoLegivel(codigo)} já está na lista.` });
      return;
    }
    try {
      const { res, data } = await callApi<{ peca: Peca }>(`/api/painel/pecas?codigo=${codigo}`);
      if (!res.ok || !data.peca) { setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível ler a etiqueta.' }); return; }
      const peca = data.peca;
      if (peca.status !== 'estoque') {
        navigator.vibrate?.([80, 60, 80]);
        setAviso({ tipo: 'erro', texto: `${peca.produto} (${codigoLegivel(peca.codigo)}) ${STATUS_LABEL[peca.status]}.` });
        return;
      }
      setFeita(null);
      setLidas(l => l.some(p => p.codigo === peca.codigo) ? l : [...l, peca]);
      setAviso({ tipo: 'ok', texto: `${peca.produto} · ${peca.variacao}` });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente bipar de novo.' });
    }
  }, []);

  async function darBaixa() {
    setEnviando(true);
    try {
      const codigos = lidas.map(p => p.codigo);
      const { res, data } = await callApi('/api/painel/pecas/saida', { method: 'POST', body: { codigos, motivo } });
      if (!res.ok) { setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível dar baixa.' }); return; }
      setFeita({ codigos, texto: `Baixa de ${plural(codigos.length, 'peça', 'peças')}: ${MOTIVO_SAIDA_LABEL[motivo]}.` });
      setLidas([]);
      setAviso(null);
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Nada mudou; tente de novo.' });
    } finally {
      setEnviando(false);
    }
  }

  async function desfazer() {
    if (!feita) return;
    setEnviando(true);
    try {
      const { res, data } = await callApi('/api/painel/pecas/desfazer', { method: 'POST', body: { codigos: feita.codigos } });
      if (!res.ok) { setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível desfazer.' }); return; }
      setFeita(null);
      setAviso({ tipo: 'ok', texto: 'Desfeito: as peças voltaram ao estoque.' });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente desfazer de novo.' });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center gap-3 text-[13px] font-semibold text-mid">
        Motivo da saída
        <select value={motivo} onChange={e => setMotivo(e.target.value as Motivo)}
          className="border border-mist bg-white h-10 flex-1 rounded-lg px-3 text-[14px] text-ink dark:bg-warm">
          <option value="balcao">Venda no balcão</option>
          <option value="defeito">Peça com defeito</option>
          <option value="brinde">Brinde</option>
        </select>
      </label>

      <LeitorEtiqueta onCodigo={aoLer} pausado={enviando} />

      {aviso && (
        <p role="status" className={`rounded-lg px-3 py-2 text-[13px] ${aviso.tipo === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
          {aviso.texto}
        </p>
      )}

      {feita && (
        <div className="flex items-center gap-3 rounded-xl bg-ink px-4 py-3 text-[13px] font-semibold text-paper">
          <span className="flex-1">{feita.texto}</span>
          <button type="button" onClick={desfazer} disabled={enviando} className="underline underline-offset-2">Desfazer</button>
        </div>
      )}

      {lidas.length > 0 && (
        <div className="border border-mist bg-white rounded-xl dark:bg-warm">
          <ul className="divide-y divide-mist">
            {lidas.map(p => (
              <li key={p.codigo} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-ink">{p.produto}</p>
                  <p className="truncate text-[12px] text-faint">{p.variacao} · <span className="font-mono">{codigoLegivel(p.codigo)}</span></p>
                </div>
                <button type="button" aria-label={`Tirar ${codigoLegivel(p.codigo)} da lista`}
                  onClick={() => setLidas(l => l.filter(x => x.codigo !== p.codigo))}
                  className="h-9 rounded-full px-3 text-[12px] font-semibold text-faint hover:bg-warm hover:text-ink">Tirar</button>
              </li>
            ))}
          </ul>
          <div className="border-mist border-t p-3">
            <button type="button" onClick={darBaixa} disabled={enviando} className={`${botaoPrincipal} w-full`}>
              {enviando ? 'Salvando…' : `Dar baixa em ${plural(lidas.length, 'peça', 'peças')}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Etiquetar: entrada e reimpressão ─────────────────────────────────── */

function Etiquetar() {
  const { items, loading, loadError } = useInventoryItems<Item>('pecas');
  const [busca, setBusca] = useState('');
  const [sku, setSku] = useState('');
  const [quantidade, setQuantidade] = useState(1);
  const [existente, setExistente] = useState(false);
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

  if (loading) return <div className="skeleton h-64 rounded-xl" />;
  if (loadError) return <PanelErrorState message="Não foi possível carregar o estoque." />;

  if (pecas.length) {
    return <Impressao pecas={pecas} titulo={titulo} onVoltar={() => setPecas([])} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="border border-mist bg-white rounded-xl p-4 dark:bg-warm">
        <label className="text-[13px] font-semibold text-mid" htmlFor="busca-variacao">Qual peça?</label>
        <input id="busca-variacao" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar pelo nome, tamanho ou cor"
          className="border border-mist bg-white mt-2 h-11 w-full rounded-lg px-3 text-[14px] dark:bg-warm" />
        <ul className="border border-mist mt-2 max-h-72 divide-y divide-mist overflow-y-auto rounded-lg">
          {filtrados.map(i => (
            <li key={i.id}>
              <button type="button" onClick={() => setSku(i.id)} aria-pressed={sku === i.id}
                className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${sku === i.id ? 'bg-ink text-paper' : 'hover:bg-warm'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold">{i.productName ?? i.productId}</span>
                  <span className={`block truncate text-[12px] ${sku === i.id ? 'text-paper/80' : 'text-faint'}`}>{variantLabel(i.variant)}</span>
                </span>
                <span className="shrink-0 text-[12px]">{plural(i.quantity, 'peça', 'peças')}</span>
              </button>
            </li>
          ))}
          {!filtrados.length && <li className="px-3 py-3 text-[13px] text-faint">Nada encontrado.</li>}
        </ul>
      </div>

      {escolhido && (
        <div className="border border-mist bg-white flex flex-col gap-4 rounded-xl p-4 dark:bg-warm">
          <fieldset className="flex flex-col gap-2 text-[13.5px]">
            <legend className="mb-1 text-[13px] font-semibold text-mid">De onde vêm as peças?</legend>
            <label className="flex items-start gap-2">
              <input type="radio" checked={!existente} onChange={() => setExistente(false)} className="mt-1" />
              <span><strong>Chegaram agora.</strong> Soma no estoque.</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" checked={existente} onChange={() => setExistente(true)} className="mt-1" />
              <span><strong>Já estavam na loja.</strong> Só etiqueta, o número do estoque não muda.</span>
            </label>
          </fieldset>
          <label className="flex items-center gap-3 text-[13px] font-semibold text-mid">
            Quantas etiquetas
            <input type="number" inputMode="numeric" min={1} max={200} value={quantidade}
              onChange={e => setQuantidade(Math.max(1, Math.min(200, Math.floor(Number(e.target.value) || 1))))}
              className="border border-mist bg-white h-11 w-24 rounded-lg px-3 text-[15px] text-ink dark:bg-warm" />
          </label>
          {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-800">{erro}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={gerar} disabled={gerando} className={`${botaoPrincipal} flex-1`}>
              {gerando ? 'Gerando…' : `Gerar ${plural(quantidade, 'etiqueta', 'etiquetas')}`}
            </button>
            <button type="button" onClick={reimprimir} disabled={gerando} className={botaoSecundario}>
              Reimprimir as que já existem
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Impressao({ pecas, titulo, onVoltar }: { pecas: Peca[]; titulo: string; onVoltar: () => void }) {
  const [imagens, setImagens] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [imprimindo, setImprimindo] = useState(false);
  const [paraSistema, setParaSistema] = useState(false);
  const canvases = useRef<HTMLCanvasElement[]>([]);

  useEffect(() => {
    canvases.current = pecas.map(p => desenharEtiqueta(document.createElement('canvas'), p));
    setImagens(canvases.current.map(c => c.toDataURL('image/png')));
  }, [pecas]);

  async function naB1() {
    setImprimindo(true);
    setStatus('Conectando à impressora…');
    try {
      await imprimirEtiquetas(canvases.current, n => setStatus(`Imprimindo ${n} de ${pecas.length}…`));
      setStatus(`Pronto: ${plural(pecas.length, 'etiqueta impressa', 'etiquetas impressas')}.`);
    } catch (err) {
      const nome = err instanceof Error ? err.name : '';
      setStatus(nome === 'NotFoundError'
        ? 'Nenhuma impressora escolhida. Ligue a B1 e tente de novo.'
        : 'A impressora não respondeu. Confira se está ligada, com papel e perto do celular, e tente de novo.');
    } finally {
      setImprimindo(false);
    }
  }

  function pelaImpressaoDoCelular() {
    setParaSistema(true);
    document.body.classList.add('imprimindo-etiquetas');
    const fim = () => {
      document.body.classList.remove('imprimindo-etiquetas');
      setParaSistema(false);
      window.removeEventListener('afterprint', fim);
    };
    window.addEventListener('afterprint', fim);
    // Espera o React pôr as imagens no body antes de abrir a impressão.
    setTimeout(() => window.print(), 50);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="border border-mist bg-white rounded-xl p-4 dark:bg-warm">
        <p className="text-[14px] font-semibold text-ink">{titulo}</p>
        <p className="mt-1 text-[12.5px] text-faint">Cole cada etiqueta na embalagem da peça certa: o nome e a variação estão impressos nela.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {bluetoothDisponivel() && (
            <button type="button" onClick={naB1} disabled={imprimindo || !imagens.length} className={`${botaoPrincipal} flex-1`}>
              Imprimir na B1 (Bluetooth)
            </button>
          )}
          <button type="button" onClick={pelaImpressaoDoCelular} disabled={imprimindo || !imagens.length} className={botaoSecundario}>
            Outra impressora
          </button>
        </div>
        {status && <p role="status" className="mt-3 text-[13px] text-mid">{status}</p>}
        {!bluetoothDisponivel() && (
          <p className="mt-3 text-[12.5px] text-faint">Para imprimir direto na B1, abra o painel no Chrome do celular Android.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {imagens.map((src, i) => (
           
          <img key={pecas[i].codigo} src={src} alt={`Etiqueta ${codigoLegivel(pecas[i].codigo)}`}
            className="border border-mist bg-white w-full rounded-lg p-1.5 shadow-sm" />
        ))}
      </div>

      <button type="button" onClick={onVoltar} className={botaoSecundario}>Etiquetar outras peças</button>

      {paraSistema && createPortal(
        <div className="etiquetas-impressao">
          { }
          {imagens.map((src, i) => <img key={pecas[i].codigo} src={src} alt="" />)}
        </div>,
        document.body,
      )}
    </div>
  );
}
