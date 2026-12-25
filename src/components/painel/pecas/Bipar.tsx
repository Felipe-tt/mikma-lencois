'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

import { LeitorEtiqueta, type RetornoLeitura } from '@/components/painel/LeitorEtiqueta';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconCheck } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { bipe } from '@/lib/inventory/bipe';
import { codigoLegivel, MOTIVO_SAIDA_LABEL, type Peca } from '@/lib/inventory/pecas';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import { botaoPrincipal, tituloPasso } from './estilos';
import { Aviso, LinhaPeca, Pilulas } from './PecasUi';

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
  const [feita, setFeita] = useState<{ codigos: string[]; texto: string; motivo: string } | null>(null);
  const lidasRef = useRef(lidas);
  useEffect(() => {
    lidasRef.current = lidas;
  }, [lidas]);

  /** `curto`: o que aparece em cima do código, na câmera; `codigo`: de qual etiqueta é. */
  const sinal = useCallback((tipo: 'ok' | 'erro' | 'aviso', texto: string, curto = texto, codigo?: string) => {
    bipe(tipo === 'ok' ? 'ok' : 'erro');
    setRetorno(r => ({ tipo, n: (r?.n ?? 0) + 1, texto: curto, codigo }));
    setAviso({ tipo: tipo === 'ok' ? 'ok' : 'erro', texto });
  }, []);

  const aoLer = useCallback(
    async (codigo: string) => {
      if (lidasRef.current.some(p => p.codigo === codigo)) {
        sinal('aviso', 'Essa peça já está na lista.', 'Já está na lista', codigo);
        return;
      }
      try {
        const { res, data } = await callApi<{ peca: Peca }>(`/api/painel/pecas?codigo=${codigo}`);
        if (!res.ok || !data.peca) {
          sinal('erro', data.error ?? 'Não foi possível ler a etiqueta.', data.error ?? 'Não deu para ler', codigo);
          return;
        }
        const peca = data.peca;
        if (peca.status !== 'estoque') {
          const st = STATUS_LABEL[peca.status];
          sinal(
            'erro',
            `${peca.produto} (${codigoLegivel(peca.codigo)}) ${st}.`,
            st.charAt(0).toUpperCase() + st.slice(1),
            codigo,
          );
          return;
        }
        setFeita(null);
        setLidas(l => (l.some(p => p.codigo === peca.codigo) ? l : [peca, ...l]));
        sinal('ok', `${peca.produto}, ${peca.variacao}`, `${peca.produto} · ${peca.variacao}`, codigo);
      } catch {
        sinal('erro', 'Sem conexão. Tente bipar de novo.', 'Sem conexão', codigo);
      }
    },
    [sinal],
  );

  async function darBaixa(confirmado = false) {
    setEnviando(true);
    try {
      const codigos = lidas.map(p => p.codigo);
      const { res, data } = await callApi('/api/painel/pecas/saida', {
        method: 'POST',
        body: { codigos, motivo, confirmado },
      });
      if (!res.ok && data.code === 'reservada' && !confirmado) {
        // A peça pode ser de um pedido do site: só sai se a pessoa confirmar.
        setEnviando(false);
        const { confirmed } = await confirmDialog({
          message: 'Peça reservada para pedido',
          detail: `${data.error ?? ''} Dar baixa mesmo assim?`.trim(),
          confirmLabel: 'Dar baixa',
          variant: 'danger',
        });
        if (confirmed) await darBaixa(true);
        return;
      }
      if (!res.ok) {
        sinal('erro', data.error ?? 'Não foi possível dar baixa.');
        return;
      }
      setFeita({
        codigos,
        texto: `${plural(codigos.length, 'peça saiu', 'peças saíram')} do estoque.`,
        motivo: MOTIVO_SAIDA_LABEL[motivo],
      });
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
      const { res, data } = await callApi('/api/painel/pecas/desfazer', {
        method: 'POST',
        body: { codigos: feita.codigos },
      });
      if (!res.ok) {
        setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível desfazer.' });
        return;
      }
      setFeita(null);
      setAviso({ tipo: 'ok', texto: 'Desfeito. As peças voltaram ao estoque.' });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente desfazer de novo.' });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className={`flex flex-col gap-4 ${lidas.length ? 'pb-28 lg:pb-0' : ''}`}>
      <div className="flex flex-col gap-2">
        <p className={tituloPasso}>Por que está saindo?</p>
        <Pilulas rotulo="Motivo da saída" opcoes={MOTIVOS} valor={motivo} onChange={setMotivo} />
      </div>

      <LeitorEtiqueta onCodigo={aoLer} pausado={enviando} retorno={retorno} />

      {aviso && <Aviso key={aviso.texto} {...aviso} />}

      {feita && (
        <div className="leitor-pop flex flex-col gap-4 rounded-2xl bg-emerald-50 p-5 dark:bg-emerald-950/40">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={22} />
            </span>
            <div>
              <p className="text-[18px] leading-tight font-semibold text-emerald-950 dark:text-emerald-100">
                Pronto! {feita.texto}
              </p>
              <p className="mt-0.5 text-[15px] text-emerald-900/80 sm:text-[14px] dark:text-emerald-200/80">
                {feita.motivo}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={desfazer}
            disabled={enviando}
            className="border bg-paper h-12 rounded-full border-emerald-900/20 text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
          >
            Desfazer
          </button>
        </div>
      )}

      {lidas.length > 0 && (
        <section className="border border-mist bg-paper rounded-2xl">
          <h2 className="border-mist border-b px-4 py-3.5 text-[16px] font-semibold text-ink">
            {/* Cada bipe soma rolando o número, e a peça entra no topo da
                lista com um fade curto: dá para ver que entrou sem olhar duas vezes. */}
            <Rolling value={lidas.length} className="tabular-nums" />{' '}
            {lidas.length === 1 ? 'peça bipada' : 'peças bipadas'}
          </h2>
          <ul className="divide-y divide-mist px-4">
            {lidas.map(p => (
              <LinhaPeca
                key={p.codigo}
                peca={p}
                className="animate-fade-up"
                acao={{
                  rotulo: `Tirar ${codigoLegivel(p.codigo)} da lista`,
                  onClick: () => setLidas(l => l.filter(x => x.codigo !== p.codigo)),
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {lidas.length > 0 && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button
            type="button"
            onClick={() => darBaixa()}
            disabled={enviando}
            aria-busy={enviando || undefined}
            className={`${botaoPrincipal} w-full`}
          >
            <BusyLabel
              busy={enviando}
              spinner="light"
              busyText="Salvando…"
              idle={`Dar baixa em ${plural(lidas.length, 'peça', 'peças')}`}
            />
          </button>
        </div>
      )}
    </div>
  );
}
