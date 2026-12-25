'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { LeitorEtiqueta, type RetornoLeitura } from '@/components/painel/LeitorEtiqueta';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconCheck, IconInfo, IconListCheck, IconSearch, IconStore } from '@/components/ui/Icon';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { bipe } from '@/lib/inventory/bipe';
import { avisoFalhas, enviarEmLotes } from '@/lib/inventory/lotesPecas';
import { codigoLegivel, type Peca } from '@/lib/inventory/pecas';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import { STATUS_LABEL } from './Bipar';
import { botaoPrincipal, botaoSecundario, caixa, tituloPasso } from './estilos';
import {
  Aviso,
  CartaoVariacao,
  EscolherVariacao,
  FotoProduto,
  LinhaPeca,
  partesVariacao,
  SeloTamanho,
  type ItemVariacao,
} from './PecasUi';

type Item = ItemVariacao & { quantity: number };
interface Resumo {
  faltando: Peca[];
  foraDoLugar: Peca[];
  desconhecidos: string[];
  semEtiqueta: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>;
  lidas: number;
}
interface Rascunho {
  escopo: string;
  codigos: string[];
}

/** O bipado fica no aparelho: recarregar a página no meio não perde a contagem. */
const CHAVE = 'inventario-pecas';

function lerRascunho(): Rascunho {
  try {
    const r = JSON.parse(localStorage.getItem(CHAVE) ?? '') as Rascunho;
    if (Array.isArray(r.codigos) && typeof r.escopo === 'string') return r;
  } catch {
    /* sem rascunho */
  }
  return { escopo: '', codigos: [] };
}
function salvarRascunho(r: Rascunho) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(r));
  } catch {
    /* só conveniência */
  }
}

function emLotes(url: string, codigos: string[]) {
  return enviarEmLotes(codigos, async parte => {
    const { res, data } = await callApi<{ baixa: number }>(url, { method: 'POST', body: { codigos: parte } });
    return { ok: res.ok, erro: data.error, baixa: data.baixa };
  });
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
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [retorno, setRetorno] = useState<RetornoLeitura | null>(null);
  const escopoRef = useRef(escopo);
  useEffect(() => {
    escopoRef.current = escopo;
  }, [escopo]);

  const [escolhendo, setEscolhendo] = useState(false);
  const ordenados = useMemo(
    () =>
      [...items].sort((a, b) =>
        `${a.productName ?? ''} ${variantLabel(a.variant)}`.localeCompare(
          `${b.productName ?? ''} ${variantLabel(b.variant)}`,
        ),
      ),
    [items],
  );
  const escolhido = items.find(i => i.id === escopo);

  const codigosRef = useRef(codigos);
  useEffect(() => {
    codigosRef.current = codigos;
  }, [codigos]);

  const aoLer = useCallback((codigo: string) => {
    const lista = codigosRef.current;
    if (lista.includes(codigo)) {
      // Já contada: só avisa na câmera, sem bipe (a etiqueta parada na
      // frente da lente seria lida de novo a cada poucos segundos).
      setRetorno(r => ({ tipo: 'aviso', n: (r?.n ?? 0) + 1, texto: 'Essa já foi contada', codigo }));
      return;
    }
    const nova = [...lista, codigo];
    codigosRef.current = nova;
    setCodigos(nova);
    salvarRascunho({ escopo: escopoRef.current, codigos: nova });
    setRetorno(r => ({ tipo: 'ok', n: (r?.n ?? 0) + 1, texto: `${nova.length}ª peça contada`, codigo }));
    bipe('ok');
  }, []);

  function mudarEscopo(e: string) {
    setEscopo(e);
    salvarRascunho({ escopo: e, codigos });
  }

  async function recomecar() {
    if (codigos.length) {
      const { confirmed } = await confirmDialog({
        message: 'Começar de novo?',
        detail: `As ${plural(codigos.length, 'etiqueta bipada', 'etiquetas bipadas')} saem da lista.`,
        confirmLabel: 'Recomeçar',
      });
      if (!confirmed) return;
    }
    setCodigos([]);
    setResumo(null);
    setAviso(null);
    salvarRascunho({ escopo, codigos: [] });
  }

  /** `depois`: o aviso de uma ação que acabou de dar certo, mostrado com o resultado novo. */
  async function conferir(depois: { tipo: 'ok' | 'erro'; texto: string } | null = null) {
    setOcupado(true);
    setAviso(null);
    // A ação já mudou o estoque: se a conferência falhar, não some o que aconteceu.
    const antes = (erro: string) =>
      depois ? `${depois.texto} ${erro} A lista abaixo pode estar desatualizada.` : erro;
    try {
      const { res, data } = await callApi<Resumo>('/api/painel/pecas/inventario', {
        method: 'POST',
        body: { codigos, skus: escopo ? [escopo] : [] },
      });
      if (!res.ok) {
        setAviso({ tipo: 'erro', texto: antes(data.error ?? 'Não foi possível conferir.') });
        return;
      }
      setResumo(data as Resumo);
      setAviso(depois);
    } catch {
      setAviso({ tipo: 'erro', texto: antes('Sem conexão. O bipado continua salvo; tente de novo.') });
    } finally {
      setOcupado(false);
    }
  }

  async function marcarPerdidas() {
    if (!resumo?.faltando.length) return;
    const n = resumo.faltando.length;
    const { confirmed } = await confirmDialog({
      message: `Dar ${plural(n, 'peça', 'peças')} como ${n === 1 ? 'perdida' : 'perdidas'}?`,
      detail: 'Se aparecerem depois, dá para voltar ao estoque.',
      confirmLabel: 'Dar baixa',
    });
    if (!confirmed) return;
    setOcupado(true);
    try {
      const r = await emLotes(
        '/api/painel/pecas/perdidas',
        resumo.faltando.map(p => p.codigo),
      );
      if (!r.feitos.length) {
        setAviso({ tipo: 'erro', texto: r.erros.join(' ') || 'Não foi possível dar baixa.' });
        return;
      }
      const feitas = r.feitos.length;
      const ok = `${plural(feitas, 'peça saiu', 'peças saíram')} como ${feitas === 1 ? 'perdida' : 'perdidas'}.`;
      // Confere de novo: as que falharam continuam em "Não apareceram".
      await conferir(
        r.falharam.length ? { tipo: 'erro', texto: `${ok} ${avisoFalhas(r)}` } : { tipo: 'ok', texto: ok },
      );
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Confira de novo antes de repetir.' });
    } finally {
      setOcupado(false);
    }
  }

  async function voltarAoEstoque(pecas: Peca[]) {
    setOcupado(true);
    try {
      const r = await emLotes(
        '/api/painel/pecas/desfazer',
        pecas.map(p => p.codigo),
      );
      if (!r.feitos.length) {
        setAviso({ tipo: 'erro', texto: r.erros.join(' ') || 'Não foi possível devolver ao estoque.' });
        return;
      }
      const ok = `${plural(r.feitos.length, 'peça voltou', 'peças voltaram')} ao estoque.`;
      await conferir(
        r.falharam.length ? { tipo: 'erro', texto: `${ok} ${avisoFalhas(r)}` } : { tipo: 'ok', texto: ok },
      );
    } catch {
      setAviso({ tipo: 'erro', texto: 'Sem conexão. Tente de novo.' });
    } finally {
      setOcupado(false);
    }
  }

  const achadas = resumo?.foraDoLugar.filter(p => p.status === 'saida' && p.saida?.motivo === 'perdida') ?? [];
  const outrasFora = resumo?.foraDoLugar.filter(p => !achadas.includes(p)) ?? [];
  const tudoCerto =
    resumo &&
    !resumo.faltando.length &&
    !resumo.foraDoLugar.length &&
    !resumo.desconhecidos.length &&
    !resumo.semEtiqueta.length;

  if (resumo) {
    return (
      <div className="flex flex-col gap-4">
        {aviso && <Aviso {...aviso} />}
        {tudoCerto && (
          <div className="leitor-pop flex flex-col items-center gap-3 rounded-2xl bg-emerald-50 px-5 py-8 text-center dark:bg-emerald-950/40">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={28} />
            </span>
            <p className="font-display text-[20px] leading-tight text-emerald-900 dark:text-emerald-100">Tudo certo</p>
            <p className="text-[15.5px] text-emerald-800 dark:text-emerald-200">
              {plural(resumo.lidas, 'peça conferida', 'peças conferidas')}, nada faltando.
            </p>
          </div>
        )}

        {resumo.faltando.length > 0 && (
          <Bloco
            tom="erro"
            titulo={`Não ${resumo.faltando.length === 1 ? 'apareceu' : 'apareceram'}: ${plural(resumo.faltando.length, 'peça', 'peças')}`}
            texto="Não foram bipadas. Procure mais uma vez antes de dar baixa."
          >
            <ListaPecas pecas={resumo.faltando} />
            <button
              type="button"
              onClick={marcarPerdidas}
              disabled={ocupado}
              className={`${botaoPrincipal} mt-3 w-full`}
            >
              Dar baixa {resumo.faltando.length === 1 ? 'na peça perdida' : `nas ${resumo.faltando.length} perdidas`}
            </button>
          </Bloco>
        )}

        {achadas.length > 0 && (
          <Bloco
            tom="ok"
            titulo={`${achadas.length === 1 ? 'Apareceu' : 'Apareceram'}: ${plural(achadas.length, 'peça', 'peças')}`}
            texto="Estavam marcadas como perdidas."
          >
            <ListaPecas pecas={achadas} />
            <button
              type="button"
              onClick={() => voltarAoEstoque(achadas)}
              disabled={ocupado}
              className={`${botaoPrincipal} mt-3 w-full`}
            >
              Voltar ao estoque
            </button>
          </Bloco>
        )}

        {outrasFora.length > 0 && (
          <Bloco
            tom="atencao"
            titulo={`Fora do lugar: ${plural(outrasFora.length, 'peça', 'peças')}`}
            texto="O sistema diz que já saíram. Confira cada uma."
          >
            <ListaPecas pecas={outrasFora} detalhe={p => STATUS_LABEL[p.status]} />
          </Bloco>
        )}

        {resumo.desconhecidos.length > 0 && (
          <Bloco
            tom="atencao"
            titulo={`Etiquetas desconhecidas: ${resumo.desconhecidos.length}`}
            texto="Troque a etiqueta destas peças."
          >
            <div className="flex flex-wrap gap-1.5">
              {resumo.desconhecidos.map(c => (
                <span key={c} className="rounded-md bg-warm px-2 py-1 font-mono text-[15px] tracking-wide text-ink">
                  {codigoLegivel(c)}
                </span>
              ))}
            </div>
          </Bloco>
        )}

        {resumo.semEtiqueta.length > 0 && (
          <Bloco tom="info" titulo="Ainda sem etiqueta" texto="Faltam etiquetas nestas peças.">
            <ul className="divide-y divide-mist">
              {resumo.semEtiqueta.map(s => {
                const { tamanho, resto } = partesVariacao(s.variacao);
                return (
                  <li key={s.sku} className="flex items-center gap-3 py-3">
                    <FotoProduto
                      productId={s.sku.slice(0, s.sku.lastIndexOf('_'))}
                      nome={s.produto}
                      detalhe={s.variacao}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-[15.5px] leading-tight font-semibold text-ink">
                        {s.produto}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[15px] text-mid sm:text-[13.5px]">
                        <SeloTamanho tamanho={tamanho} />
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
          </Bloco>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => setResumo(null)}
            disabled={ocupado}
            className={`${botaoSecundario} flex-1`}
          >
            Continuar bipando
          </button>
          <button type="button" onClick={recomecar} disabled={ocupado} className={botaoSecundario}>
            Começar de novo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-24 lg:pb-0">
      <section className={caixa}>
        <h2 className={tituloPasso}>O que vai conferir?</h2>
        <div role="radiogroup" aria-label="O que vai conferir" className="mt-3 grid grid-cols-2 gap-2">
          {[
            { ativo: !escopo, icone: <IconStore size={22} />, titulo: 'A loja toda', onClick: () => mudarEscopo('') },
            {
              ativo: !!escopo,
              icone: <IconSearch size={22} />,
              titulo: 'Uma peça só',
              onClick: () => setEscolhendo(true),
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
        {escolhido && (
          <div className="leitor-pop mt-3 flex flex-col gap-2">
            <CartaoVariacao item={escolhido} ativo />
            <button
              type="button"
              onClick={() => setEscolhendo(true)}
              className="border border-mist h-12 rounded-full text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
            >
              Trocar de peça
            </button>
          </div>
        )}
      </section>
      {escolhendo && (
        <EscolherVariacao
          itens={ordenados}
          titulo="Qual peça vai conferir?"
          onEscolher={mudarEscopo}
          onFechar={() => setEscolhendo(false)}
        />
      )}

      <LeitorEtiqueta onCodigo={aoLer} pausado={ocupado} retorno={retorno} />

      <div className={`${caixa} flex items-center gap-4`}>
        <div className="flex h-20 min-w-20 items-center justify-center rounded-2xl bg-ink px-3">
          <p
            key={codigos.length}
            className="font-display tabular-nums leitor-pop text-4xl text-paper"
            aria-live="polite"
          >
            {codigos.length}
          </p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold text-ink">
            {codigos.length === 1 ? 'etiqueta bipada' : 'etiquetas bipadas'}
          </p>
          <p className="mt-0.5 text-[15px] text-mid sm:text-[14.5px]">Bipe as peças uma por uma.</p>
        </div>
      </div>

      {aviso && <Aviso {...aviso} />}

      {codigos.length > 0 && (
        <button
          type="button"
          onClick={recomecar}
          disabled={ocupado}
          className="self-center px-3 py-2 text-[15px] font-semibold text-mid underline underline-offset-4 sm:text-[14.5px]"
        >
          Começar de novo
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

function Bloco({
  tom,
  titulo,
  texto,
  children,
}: {
  tom: keyof typeof TONS_BLOCO;
  titulo: string;
  texto: string;
  children: React.ReactNode;
}) {
  const { icone: Icone, cor } = TONS_BLOCO[tom];
  return (
    <section className={caixa}>
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${cor}`}>
          <Icone size={20} />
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

function ListaPecas({ pecas, detalhe }: { pecas: Peca[]; detalhe?: (p: Peca) => string }) {
  return (
    <ul className="max-h-80 divide-y divide-mist overflow-y-auto">
      {pecas.map(p => (
        <LinhaPeca key={p.codigo} peca={p} detalhe={detalhe?.(p)} />
      ))}
    </ul>
  );
}
