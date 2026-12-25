'use client';
import { useEffect, useState } from 'react';

import { buscarMesDoPrimeiroPagamento, buscarPedidosPagos, buscarUltimosPagos } from '@/lib/orders/pedidosPagos';
import {
  deslocarPeriodo,
  ehAno,
  intervaloDoPeriodo,
  mesmoPeriodoAnoPassado,
  type Periodo,
} from '@/lib/orders/vendasPeriodo';
import type { Order } from '@/types';

/**
 * Pedidos pagos do período escolhido no Início, do período anterior e do
 * mesmo mês do ano passado.
 *
 * O mês de hoje vem ao vivo da consulta que a página já mantém aberta
 * (`aoVivo`): venda nova aparece sem recarregar. O resto é passado e quase
 * não muda: uma leitura por intervalo, guardada na memória da aba por 10
 * minutos. Voltar a um mês já visto é instantâneo e não lê de novo.
 */
const VALIDADE_MS = 10 * 60_000;
const guardados = new Map<string, { em: number; valor: unknown }>();
const emAndamento = new Map<string, Promise<void>>();

function garantir(chave: string, buscar: () => Promise<unknown>): Promise<void> {
  const guardado = guardados.get(chave);
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return Promise.resolve();
  let andamento = emAndamento.get(chave);
  if (!andamento) {
    andamento = buscar()
      .then(valor => {
        guardados.set(chave, { em: Date.now(), valor });
      })
      .finally(() => emAndamento.delete(chave));
    emAndamento.set(chave, andamento);
  }
  return andamento;
}

/**
 * Cópia do que já foi lido, para o estado do React. A tela lê só daqui,
 * nunca do Map direto: o React Compiler memoriza a montagem pelos
 * argumentos e não veria o Map mudar.
 */
type Lidos = Record<string, unknown>;
const copiaDosGuardados = (): Lidos => Object.fromEntries([...guardados].map(([chave, g]) => [chave, g.valor]));

interface Intervalo {
  inicio: string;
  fim: string;
}
const chaveDo = ({ inicio, fim }: Intervalo) => `${inicio}|${fim}`;

/**
 * O que ler no banco para um período: nada para o futuro, só a parte já
 * fechada quando o período inclui o mês de hoje (que vem ao vivo).
 */
function partesDo(p: Periodo, mesAtual: string): { intervalo?: Intervalo; aoVivo: boolean } {
  const atual = ehAno(p) ? mesAtual.slice(0, 4) : mesAtual;
  if (p > atual) return { aoVivo: false };
  if (p < atual) return { intervalo: intervaloDoPeriodo(p), aoVivo: false };
  if (!ehAno(p)) return { aoVivo: true };
  const fechado = { inicio: intervaloDoPeriodo(p).inicio, fim: intervaloDoPeriodo(mesAtual).inicio };
  return { intervalo: fechado.inicio < fechado.fim ? fechado : undefined, aoVivo: true };
}

const periodosDe = (p: Periodo) => [p, deslocarPeriodo(p, -1), ...(ehAno(p) ? [] : [mesmoPeriodoAnoPassado(p)])];

/** Pedidos do período, se tudo o que ele precisa já estiver guardado. */
function montar(p: Periodo, mesAtual: string, aoVivo: Order[], lidos: Lidos): Order[] | undefined {
  const { intervalo, aoVivo: usaAoVivo } = partesDo(p, mesAtual);
  const doBanco = intervalo ? (lidos[chaveDo(intervalo)] as Order[] | undefined) : [];
  if (!doBanco) return undefined;
  return usaAoVivo ? [...aoVivo, ...doBanco] : doBanco;
}

export interface VendasDoPeriodo {
  periodo: Periodo;
  atual: Order[];
  anterior: Order[];
  /** Mesmo mês do ano passado; null na visão do ano (é o anterior). */
  anoPassado: Order[] | null;
}

function montarTudo(p: Periodo, mesAtual: string, aoVivo: Order[], lidos: Lidos): VendasDoPeriodo | null {
  const [atual, anterior, anoPassado] = periodosDe(p).map(x => montar(x, mesAtual, aoVivo, lidos));
  if (!atual || !anterior || (!ehAno(p) && !anoPassado)) return null;
  return { periodo: p, atual, anterior, anoPassado: anoPassado ?? null };
}

export function useVendasDoPeriodo(aoVivo: Order[], mesAtual: string) {
  const [pedido, setPedido] = useState<Periodo>(mesAtual);
  const [mostrado, setMostrado] = useState<Periodo>(mesAtual);
  const [erro, setErro] = useState<Periodo | null>(null);
  const [tentativa, setTentativa] = useState(0);
  // Atualiza quando uma leitura termina: a tela volta a montar com o novo.
  const [lidos, setLidos] = useState(copiaDosGuardados);

  // Na virada do mês com o painel aberto, quem olhava o mês de hoje segue
  // no mês novo.
  const [mesVisto, setMesVisto] = useState(mesAtual);
  if (mesVisto !== mesAtual) {
    setMesVisto(mesAtual);
    if (pedido === mesVisto) setPedido(mesAtual);
  }

  // Troca o que está na tela só quando o período pedido já tem tudo: até
  // lá, o anterior fica (esmaecido), sem esqueleto nem pulo.
  const pronto = montarTudo(pedido, mesAtual, aoVivo, lidos);
  if (pronto && mostrado !== pedido) setMostrado(pedido);
  const dados = pronto ?? montarTudo(mostrado, mesAtual, aoVivo, lidos);

  useEffect(() => {
    let vivo = true;
    const leituras = periodosDe(pedido)
      .map(p => partesDo(p, mesAtual).intervalo)
      .filter((i): i is Intervalo => !!i)
      .map(i => garantir(chaveDo(i), () => buscarPedidosPagos(i.inicio, i.fim)));
    Promise.all(leituras).then(
      () => {
        if (vivo) setLidos(copiaDosGuardados());
      },
      err => {
        console.error('[painel] vendas do período:', err);
        if (vivo) setErro(pedido);
      },
    );
    return () => {
      vivo = false;
    };
  }, [pedido, mesAtual, tentativa]);

  // Uma vez por aba: a venda mais recente (para o mês sem venda) e o mês
  // da primeira (até onde dá para voltar).
  useEffect(() => {
    let vivo = true;
    Promise.all([
      garantir('ultimos', () => buscarUltimosPagos()),
      garantir('primeiro', () => buscarMesDoPrimeiroPagamento()),
    ]).then(
      () => {
        if (vivo) setLidos(copiaDosGuardados());
      },
      err => console.error('[painel] primeira e última venda:', err),
    );
    return () => {
      vivo = false;
    };
  }, []);

  return {
    dados,
    carregando: pedido !== mostrado && erro !== pedido,
    erro: erro === pedido,
    pedido,
    irPara: (p: Periodo) => {
      setErro(null);
      setPedido(p);
    },
    tentarDeNovo: () => {
      setErro(null);
      setTentativa(n => n + 1);
    },
    ultimosPagos: (lidos.ultimos as Order[] | undefined) ?? [],
    mesDoPrimeiroPagamento: lidos.primeiro as string | null | undefined,
  };
}
