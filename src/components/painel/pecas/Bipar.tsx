'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { callApi } from '@/lib/callApi';
import { plural } from '@/lib/plural';
import { bipe } from '@/lib/bipe';
import { codigoLegivel, MOTIVO_SAIDA_LABEL, type Peca } from '@/lib/pecas';
import { LeitorEtiqueta, type RetornoLeitura } from '@/components/painel/LeitorEtiqueta';
import { IconCheck } from '@/components/ui/Icon';
import { botaoPrincipal } from './estilos';
import { Aviso, LinhaPeca, Pilulas } from './ui';

type Motivo = 'balcao' | 'defeito' | 'brinde';
const MOTIVOS = [
  { valor: 'balcao', nome: 'Venda' },
  { valor: 'defeito', nome: 'Defeito' },
  { valor: 'brinde', nome: 'Brinde' },
] as const;

export const STATUS_LABEL: Record<Peca['status'], string> = {
  estoque: 'no estoque',
  pedido: 'separada para um pedido',
  saida: 'já saiu do estoque',
};

/** Saída pelo leitor: bipa as peças, confere a lista e dá baixa de uma vez. */
export function Bipar() {
  const [motivo, setMotivo] = useState<Motivo>('balcao');
  const [lidas, setLidas] = useState<Peca[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [retorno, setRetorno] = useState<RetornoLeitura | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feita, setFeita] = useState<{ codigos: string[]; texto: string } | null>(null);
  const lidasRef = useRef(lidas);
  useEffect(() => { lidasRef.current = lidas; }, [lidas]);

  const sinal = useCallback((tipo: 'ok' | 'erro', texto: string) => {
    bipe(tipo);
    setRetorno(r => ({ tipo, n: (r?.n ?? 0) + 1 }));
    setAviso({ tipo, texto });
  }, []);

  const aoLer = useCallback(async (codigo: string) => {
    if (lidasRef.current.some(p => p.codigo === codigo)) {
      sinal('erro', `${codigoLegivel(codigo)} já está na lista.`);
      return;
    }
    try {
      const { res, data } = await callApi<{ peca: Peca }>(`/api/painel/pecas?codigo=${codigo}`);
      if (!res.ok || !data.peca) { sinal('erro', data.error ?? 'Não foi possível ler a etiqueta.'); return; }
      const peca = data.peca;
      if (peca.status !== 'estoque') {
        sinal('erro', `${peca.produto} (${codigoLegivel(peca.codigo)}) ${STATUS_LABEL[peca.status]}.`);
        return;
      }
      setFeita(null);
      setLidas(l => l.some(p => p.codigo === peca.codigo) ? l : [peca, ...l]);
      sinal('ok', `${peca.produto} · ${peca.variacao}`);
    } catch {
      sinal('erro', 'Sem conexão. Tente bipar de novo.');
    }
  }, [sinal]);

  async function darBaixa() {
    setEnviando(true);
    try {
      const codigos = lidas.map(p => p.codigo);
      const { res, data } = await callApi('/api/painel/pecas/saida', { method: 'POST', body: { codigos, motivo } });
      if (!res.ok) { sinal('erro', data.error ?? 'Não foi possível dar baixa.'); return; }
      setFeita({ codigos, texto: `Baixa de ${plural(codigos.length, 'peça', 'peças')}: ${MOTIVO_SAIDA_LABEL[motivo]}.` });
      setLidas([]);
      setAviso(null);
    } catch {
      sinal('erro', 'Sem conexão. Nada mudou; tente de novo.');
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
    <div className={`flex flex-col gap-4 ${lidas.length ? 'pb-24 lg:pb-0' : ''}`}>
      <Pilulas rotulo="Motivo da saída" opcoes={MOTIVOS} valor={motivo} onChange={setMotivo} />

      <LeitorEtiqueta onCodigo={aoLer} pausado={enviando} retorno={retorno} />

      {aviso && <Aviso key={aviso.texto} {...aviso} />}

      {feita && (
        <div className="leitor-pop flex items-center gap-3 rounded-2xl bg-ink px-4 py-3.5 text-paper">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><IconCheck size={16} /></span>
          <p className="flex-1 text-[13.5px] leading-snug font-semibold">{feita.texto}</p>
          <button type="button" onClick={desfazer} disabled={enviando}
            className="border h-9 shrink-0 rounded-full border-paper/30 px-3.5 text-[12.5px] font-semibold transition-colors hover:bg-paper/10">
            Desfazer
          </button>
        </div>
      )}

      <section className="border border-mist bg-paper rounded-2xl">
        <div className="border-mist flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-[13px] font-bold tracking-wide text-ink uppercase">Para dar baixa</h2>
          <span className={`tabular-nums rounded-full px-2.5 py-0.5 text-[12px] font-bold ${lidas.length ? 'bg-ink text-paper' : 'bg-warm text-faint'}`}>{lidas.length}</span>
        </div>
        {lidas.length ? (
          <ul className="divide-y divide-mist px-4">
            {lidas.map(p => (
              <LinhaPeca key={p.codigo} peca={p}
                acao={{ rotulo: `Tirar ${codigoLegivel(p.codigo)} da lista`, onClick: () => setLidas(l => l.filter(x => x.codigo !== p.codigo)) }} />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-[13px] text-faint">As peças bipadas aparecem aqui. Nada sai do estoque até você confirmar.</p>
        )}
      </section>

      {lidas.length > 0 && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button type="button" onClick={darBaixa} disabled={enviando} className={`${botaoPrincipal} w-full`}>
            {enviando ? 'Salvando…' : `Dar baixa em ${plural(lidas.length, 'peça', 'peças')}`}
          </button>
        </div>
      )}
    </div>
  );
}
