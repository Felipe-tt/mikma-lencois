'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { callApi } from '@/lib/callApi';
import { plural } from '@/lib/plural';
import { bipe } from '@/lib/bipe';
import { variantLabel } from '@/lib/variantLabel';
import { codigoLegivel, type Peca } from '@/lib/pecas';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { LeitorEtiqueta, type RetornoLeitura } from '@/components/painel/LeitorEtiqueta';
import { useInventoryItems } from '@/components/painel/useInventoryItems';
import { IconAlert, IconCheck, IconInfo, IconListCheck, IconPrint, IconSearch } from '@/components/ui/Icon';
import { botaoPrincipal, botaoSecundario, caixa } from './estilos';
import { STATUS_LABEL } from './Bipar';
import { Aviso, LinhaPeca, partesVariacao, SeloTamanho } from './ui';

type Item = {
  id: string; productId: string; productName?: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
};
interface Resumo {
  faltando: Peca[]
  foraDoLugar: Peca[]
  desconhecidos: string[]
  semEtiqueta: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>
  lidas: number
}
interface Rascunho { escopo: string; codigos: string[] }

/** O bipado fica no aparelho: recarregar a página no meio não perde a contagem. */
const CHAVE = 'inventario-pecas';
const LOTE = 200;

function lerRascunho(): Rascunho {
  try {
    const r = JSON.parse(localStorage.getItem(CHAVE) ?? '') as Rascunho;
    if (Array.isArray(r.codigos) && typeof r.escopo === 'string') return r;
  } catch { /* sem rascunho */ }
  return { escopo: '', codigos: [] };
}
function salvarRascunho(r: Rascunho) {
  try { localStorage.setItem(CHAVE, JSON.stringify(r)); } catch { /* só conveniência */ }
}

async function emLotes(url: string, codigos: string[]): Promise<{ ok: boolean; erro?: string; baixa: number }> {
  let baixa = 0;
  for (let i = 0; i < codigos.length; i += LOTE) {
    const { res, data } = await callApi<{ baixa: number }>(url, { method: 'POST', body: { codigos: codigos.slice(i, i + LOTE) } });
    if (!res.ok) return { ok: false, erro: data.error, baixa };
    baixa += data.baixa ?? 0;
  }
  return { ok: true, baixa };
}

/**
 * Inventário por varredura: bipa tudo o que está na prateleira e o painel
 * diz o que sumiu, o que apareceu fora do lugar e o que ainda não tem
 * etiqueta. Nada muda sem a pessoa confirmar.
 */
export function Inventario({ onEtiquetar }: { onEtiquetar: (sku: string, quantidade: number) => void }) {
  const { items } = useInventoryItems<Item>('inventario');
  // A aba abre por toque, já no navegador: o rascunho salvo entra direto.
  const [rascunho] = useState(lerRascunho);
  const [escopo, setEscopo] = useState(rascunho.escopo);
  const [codigos, setCodigos] = useState<string[]>(rascunho.codigos);
  const [ultimas, setUltimas] = useState<string[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [retorno, setRetorno] = useState<RetornoLeitura | null>(null);
  const escopoRef = useRef(escopo);
  useEffect(() => { escopoRef.current = escopo; }, [escopo]);

  const opcoes = useMemo(() => items
    .map(i => ({ sku: i.id, nome: `${i.productName ?? i.productId} · ${variantLabel(i.variant)}` }))
    .sort((a, b) => a.nome.localeCompare(b.nome)), [items]);

  const aoLer = useCallback((codigo: string) => {
    setCodigos(lista => {
      if (lista.includes(codigo)) return lista;
      const nova = [...lista, codigo];
      salvarRascunho({ escopo: escopoRef.current, codigos: nova });
      return nova;
    });
    setUltimas(u => [codigo, ...u.filter(c => c !== codigo)].slice(0, 4));
    setRetorno(r => ({ tipo: 'ok', n: (r?.n ?? 0) + 1 }));
    bipe('ok');
  }, []);

  function mudarEscopo(e: string) {
    setEscopo(e);
    salvarRascunho({ escopo: e, codigos });
  }

  async function recomecar() {
    if (codigos.length) {
      const { confirmed } = await confirmDialog({
        message: 'Recomeçar o inventário?',
        detail: `As ${plural(codigos.length, 'etiqueta bipada', 'etiquetas bipadas')} até agora saem da lista.`,
        confirmLabel: 'Recomeçar',
      });
      if (!confirmed) return;
    }
    setCodigos([]);
    setUltimas([]);
    setResumo(null);
    setAviso(null);
    salvarRascunho({ escopo, codigos: [] });
  }

  /** `depois`: o aviso de uma ação que acabou de dar certo, mostrado com o resultado novo. */
  async function conferir(depois: { tipo: 'ok' | 'erro'; texto: string } | null = null) {
    setOcupado(true);
    setAviso(null);
    try {
      const { res, data } = await callApi<Resumo>('/api/painel/pecas/inventario', {
        method: 'POST', body: { codigos, skus: escopo ? [escopo] : [] },
      });
      if (!res.ok) { setAviso({ tipo: 'erro', texto: data.error ?? 'Não foi possível conferir.' }); return; }
      setResumo(data as Resumo);
      setAviso(depois);
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. O bipado continua salvo; tente de novo.' });
    } finally {
      setOcupado(false);
    }
  }

  async function marcarPerdidas() {
    if (!resumo?.faltando.length) return;
    const n = resumo.faltando.length;
    const { confirmed } = await confirmDialog({
      message: `Dar ${plural(n, 'peça', 'peças')} como ${n === 1 ? 'perdida' : 'perdidas'}?`,
      detail: 'Saem do estoque com o motivo "Não encontrada no inventário". Se aparecerem depois, é só bipar no próximo inventário e voltar ao estoque.',
      confirmLabel: 'Dar baixa',
    });
    if (!confirmed) return;
    setOcupado(true);
    try {
      const r = await emLotes('/api/painel/pecas/perdidas', resumo.faltando.map(p => p.codigo));
      if (!r.ok) { setAviso({ tipo: 'erro', texto: r.erro ?? 'Não foi possível dar baixa.' }); return; }
      await conferir({ tipo: 'ok', texto: `${plural(n, 'peça saiu', 'peças saíram')} como ${n === 1 ? 'perdida' : 'perdidas'}.` });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Confira de novo antes de repetir.' });
    } finally {
      setOcupado(false);
    }
  }

  async function voltarAoEstoque(pecas: Peca[]) {
    setOcupado(true);
    try {
      const r = await emLotes('/api/painel/pecas/desfazer', pecas.map(p => p.codigo));
      if (!r.ok) { setAviso({ tipo: 'erro', texto: r.erro ?? 'Não foi possível devolver ao estoque.' }); return; }
      await conferir({ tipo: 'ok', texto: `${plural(pecas.length, 'peça voltou', 'peças voltaram')} ao estoque.` });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente de novo.' });
    } finally {
      setOcupado(false);
    }
  }

  const achadas = resumo?.foraDoLugar.filter(p => p.status === 'saida' && p.saida?.motivo === 'perdida') ?? [];
  const outrasFora = resumo?.foraDoLugar.filter(p => !achadas.includes(p)) ?? [];
  const tudoCerto = resumo && !resumo.faltando.length && !resumo.foraDoLugar.length && !resumo.desconhecidos.length && !resumo.semEtiqueta.length;

  if (resumo) {
    return (
      <div className="flex flex-col gap-4">
        {aviso && <Aviso {...aviso} />}
        {tudoCerto && (
          <div className="leitor-pop flex flex-col items-center gap-3 rounded-2xl bg-emerald-50 px-5 py-8 text-center dark:bg-emerald-950/40">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white"><IconCheck size={28} /></span>
            <p className="font-display text-[20px] leading-tight text-emerald-900 dark:text-emerald-100">Tudo certo</p>
            <p className="text-[13.5px] text-emerald-800 dark:text-emerald-200">{plural(resumo.lidas, 'peça conferida', 'peças conferidas')}, nada faltando.</p>
          </div>
        )}

        {resumo.faltando.length > 0 && (
          <Bloco tom="erro" titulo={`Não ${resumo.faltando.length === 1 ? 'apareceu' : 'apareceram'}: ${plural(resumo.faltando.length, 'peça', 'peças')}`}
            texto="O sistema diz que estão na loja, mas não foram bipadas. Procure mais uma vez antes de dar baixa.">
            <ListaPecas pecas={resumo.faltando} />
            <button type="button" onClick={marcarPerdidas} disabled={ocupado} className={`${botaoPrincipal} mt-3 w-full`}>
              Dar baixa {resumo.faltando.length === 1 ? 'na peça perdida' : `nas ${resumo.faltando.length} perdidas`}
            </button>
          </Bloco>
        )}

        {achadas.length > 0 && (
          <Bloco tom="ok" titulo={`${achadas.length === 1 ? 'Apareceu' : 'Apareceram'}: ${plural(achadas.length, 'peça', 'peças')}`}
            texto="Tinham saído como perdidas num inventário anterior e estão na prateleira.">
            <ListaPecas pecas={achadas} />
            <button type="button" onClick={() => voltarAoEstoque(achadas)} disabled={ocupado} className={`${botaoPrincipal} mt-3 w-full`}>
              Voltar ao estoque
            </button>
          </Bloco>
        )}

        {outrasFora.length > 0 && (
          <Bloco tom="atencao" titulo={`Fora do lugar: ${plural(outrasFora.length, 'peça', 'peças')}`}
            texto="Estão na prateleira, mas o sistema diz que saíram ou estão no pacote de um pedido. Confira cada uma.">
            <ListaPecas pecas={outrasFora} detalhe={p => STATUS_LABEL[p.status]} />
          </Bloco>
        )}

        {resumo.desconhecidos.length > 0 && (
          <Bloco tom="atencao" titulo={`Etiquetas desconhecidas: ${resumo.desconhecidos.length}`} texto="Não existem no sistema. Troque a etiqueta dessas peças.">
            <div className="flex flex-wrap gap-1.5">
              {resumo.desconhecidos.map(c => (
                <span key={c} className="rounded-md bg-warm px-2 py-1 font-mono text-[12.5px] tracking-wide text-ink">{codigoLegivel(c)}</span>
              ))}
            </div>
          </Bloco>
        )}

        {resumo.semEtiqueta.length > 0 && (
          <Bloco tom="info" titulo="Ainda sem etiqueta" texto="O número do estoque tem mais peças do que as etiquetas. Etiquete as que faltam para o próximo inventário sair completo.">
            <ul className="divide-y divide-mist">
              {resumo.semEtiqueta.map(s => {
                const { tamanho, resto } = partesVariacao(s.variacao);
                return (
                  <li key={s.sku} className="flex items-center gap-3 py-3">
                    <SeloTamanho tamanho={tamanho} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-[14px] leading-tight font-semibold text-ink">{s.produto}</span>
                      <span className="mt-0.5 block text-[12px] text-faint">{resto && <>{resto} · </>}{plural(s.quantidade, 'sem etiqueta', 'sem etiqueta')}</span>
                    </span>
                    <button type="button" onClick={() => onEtiquetar(s.sku, s.quantidade)}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12.5px] font-semibold text-paper active:scale-[.97]">
                      <IconPrint size={14} />Etiquetar
                    </button>
                  </li>
                );
              })}
            </ul>
          </Bloco>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => setResumo(null)} disabled={ocupado} className={`${botaoSecundario} flex-1`}>Continuar bipando</button>
          <button type="button" onClick={recomecar} disabled={ocupado} className={botaoSecundario}>Novo inventário</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-24 lg:pb-0">
      <label className="flex flex-col gap-2">
        <span className="text-[12px] font-semibold tracking-wide text-faint uppercase">O que vai conferir</span>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint"><IconSearch size={16} /></span>
          <select value={escopo} onChange={e => mudarEscopo(e.target.value)}
            className="border border-mist bg-paper h-12 w-full appearance-none rounded-full pr-10 pl-11 text-[14px] font-medium text-ink">
            <option value="">A loja toda</option>
            {opcoes.map(o => <option key={o.sku} value={o.sku}>Só {o.nome}</option>)}
          </select>
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[11px] text-faint">▼</span>
        </span>
      </label>

      <LeitorEtiqueta onCodigo={aoLer} pausado={ocupado} retorno={retorno} />

      <div className={`${caixa} flex items-center gap-4`}>
        <div className="flex h-16 min-w-16 items-center justify-center rounded-2xl bg-ink px-3">
          <p key={codigos.length} className="font-display tabular-nums leitor-pop text-3xl text-paper" aria-live="polite">{codigos.length}</p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">{codigos.length === 1 ? 'etiqueta bipada' : 'etiquetas bipadas'}</p>
          {ultimas.length > 0
            ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {ultimas.map((c, i) => (
                    <span key={c} className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tracking-wide ${i === 0 ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100' : 'bg-warm text-mid'}`}>{codigoLegivel(c)}</span>
                  ))}
                </div>
              )
            : <p className="mt-0.5 text-[12.5px] text-faint">Bipe todas as peças da prateleira, uma por uma.</p>}
        </div>
      </div>

      {aviso && <Aviso {...aviso} />}

      {codigos.length > 0 && (
        <button type="button" onClick={recomecar} disabled={ocupado} className="self-center text-[12.5px] font-semibold text-faint underline underline-offset-2">
          Recomeçar do zero
        </button>
      )}

      <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <button type="button" onClick={() => conferir()} disabled={ocupado} className={`${botaoPrincipal} w-full`}>
          <IconListCheck size={18} />
          {ocupado ? 'Conferindo…' : 'Terminei, conferir'}
        </button>
      </div>
    </div>
  );
}

const TONS_BLOCO = {
  erro: { icone: IconAlert, cor: 'bg-red-600' },
  ok: { icone: IconCheck, cor: 'bg-emerald-600' },
  atencao: { icone: IconAlert, cor: 'bg-amber-500' },
  info: { icone: IconInfo, cor: 'bg-ink' },
} as const;

function Bloco({ tom, titulo, texto, children }: { tom: keyof typeof TONS_BLOCO; titulo: string; texto: string; children: React.ReactNode }) {
  const { icone: Icone, cor } = TONS_BLOCO[tom];
  return (
    <section className={caixa}>
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${cor}`}><Icone size={16} /></span>
        <div className="min-w-0">
          <h2 className="font-display text-[17px] leading-tight text-ink">{titulo}</h2>
          <p className="mt-1 text-[12.5px] leading-snug text-faint">{texto}</p>
        </div>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function ListaPecas({ pecas, detalhe }: { pecas: Peca[]; detalhe?: (p: Peca) => string }) {
  return (
    <ul className="max-h-80 divide-y divide-mist overflow-y-auto">
      {pecas.map(p => <LinhaPeca key={p.codigo} peca={p} detalhe={detalhe?.(p)} />)}
    </ul>
  );
}
