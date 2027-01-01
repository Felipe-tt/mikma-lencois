'use client';

import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { returnMoneyText } from '@/components/order/returnMoney';
import { useAuth } from '@/components/providers/AuthContext';
import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconCheck } from '@/components/ui/Icon';
import { guestAccessUid, openGuestAccess } from '@/lib/auth/guestAccess.client';
import { setReturnTo } from '@/lib/auth/returnTo';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { db } from '@/lib/firebase/db';
import { awaitsServer, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { useSafeReload } from '@/lib/hooks/useSafeReload';
import { returnWindow } from '@/lib/returns/returnRequest';
import { isClosedReturn } from '@/lib/returns/returnStatus';
import type { StepId } from '@/lib/returns/returnSteps';
import { daysToPost, returnSteps } from '@/lib/returns/returnSteps';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import { formatDayMonth } from '@/lib/utils/format';
import type { Order } from '@/types';

import {
  CourierCard,
  HowToSend,
  NewPieceSection,
  PostCode,
  RETURN_GRID,
  ReturnedPieces,
  ReturnFrame,
  ReturnSkeleton,
  StoreCard,
  longDate,
  type ReturnWithDetails,
  type StoreInfo,
} from './ReturnPageParts';

/**
 * Página da troca ou devolução: em que pé está e como as peças voltam.
 * Correios: o código em destaque (com prazo e botão de copiar), como enviar
 * e o rastreio. Uber: o entregador que vai buscar. Loja: endereço e horário. O pedido mostra um resumo com o link para cá, e os
 * e-mails da troca trazem o cliente direto para esta página.
 */
export default function ReturnPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const { buyer: user, loading } = useAuth();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [returns, setReturns] = useState<ReturnWithDetails[] | null>(null);
  const [error, setError] = useState(false);
  const { reload, offline } = useSafeReload();
  const [whats, setWhats] = useState<string | null>(null);
  const [store, setStore] = useState<StoreInfo | null>(null);

  // Link do e-mail de quem comprou sem cadastro (?acesso=, lib/auth/guestAccess.ts):
  // entra como o convidado aqui mesmo. Se não der (link vencido, outra conta
  // aberta neste aparelho), a página do pedido explica e oferece outro link.
  const [opening, setOpening] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('acesso'),
  );
  const [openedUid, setOpenedUid] = useState<string | null>(null);
  const accessTried = useRef(false);
  const accessTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (accessTimer.current) clearTimeout(accessTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (loading || accessTried.current || !opening) return;
    accessTried.current = true;
    const token = new URLSearchParams(window.location.search).get('acesso') ?? '';
    const uid = guestAccessUid(token);
    const backToOrder = () => router.replace(`/pedidos/${orderId}?acesso=${encodeURIComponent(token)}`);
    if (user) {
      if (uid !== user.uid) {
        backToOrder();
        return;
      }
      window.history.replaceState(null, '', window.location.pathname);
      queueMicrotask(() => setOpening(false));
      return;
    }
    openGuestAccess(token)
      .then(() => {
        setOpenedUid(uid);
        // Sessão não chegou (rede caiu): a página do pedido tenta de novo.
        accessTimer.current = setTimeout(backToOrder, 10_000);
      })
      .catch(backToOrder);
  }, [loading, opening, user, orderId, router]);
  useEffect(() => {
    if (!opening || !openedUid || user?.uid !== openedUid) return;
    if (accessTimer.current) clearTimeout(accessTimer.current);
    window.history.replaceState(null, '', window.location.pathname);
    queueMicrotask(() => setOpening(false));
  }, [opening, openedUid, user]);

  useEffect(() => {
    if (!loading && !user && !opening) {
      setReturnTo(window.location.pathname);
      pedirLogin(router);
    }
  }, [user, loading, opening, router]);

  useEffect(() => {
    if (!user || !orderId) return;
    const offOrder = onSnapshot(
      doc(db, 'orders', orderId),
      s => setOrder(s.exists() ? ({ id: s.id, ...s.data() } as Order) : null),
      () => setOrder(null),
    );
    const offReturns = onSnapshot(
      query(collection(db, 'returns'), where('orderId', '==', orderId), where('userId', '==', user.uid)),
      // Sem as mudanças de metadados, o vazio que a página do pedido já deixou
      // no cache, confirmado pelo servidor, não gerava evento: esqueleto eterno.
      WAIT_FOR_SERVER,
      s => {
        // Troca recém-pedida vem pela API: o cache local ainda não a tem.
        if (awaitsServer(s.empty, s)) return;
        setError(false);
        setReturns(
          s.docs
            .map(d => ({ id: d.id, ...d.data() }) as ReturnWithDetails)
            .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
        );
      },
      () => setError(true),
    );
    return () => {
      offOrder();
      offReturns();
    };
  }, [user, orderId]);

  useEffect(() => {
    fetchPublicSettings()
      .then(d => {
        const url = storeWhatsapp(d);
        const street = [
          `${d.storeAddress ?? ''}${d.storeNumber ? `, ${d.storeNumber}` : ''}`,
          d.storeNeighborhood,
          d.storeCity,
        ]
          .filter(Boolean)
          .join(', ');
        if (d.storeAddress) {
          setStore({
            endereco: street,
            mapa: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${street} ${d.storeState ?? ''}`)}`,
            horario: d.businessHours,
            fuso: d.businessHoursTimezone,
            fimDeAno: d.holidayHours,
          });
        }
        if (url) {
          setWhats(
            `${url}${url.includes('?') ? '&' : '?'}text=${encodeURIComponent(`Olá! Tenho uma dúvida sobre a troca do pedido #${orderId.slice(-8).toUpperCase()}.`)}`,
          );
        }
      })
      .catch(() => {});
  }, [orderId]);

  const short = orderId.slice(-8).toUpperCase();
  if (error && returns === null) {
    return (
      <ReturnFrame orderId={orderId} title="Troca ou devolução">
        <EmptyState
          title="Não conseguimos carregar a troca"
          description={
            offline
              ? 'Ainda sem internet. Espere o sinal voltar e toque de novo.'
              : 'Verifique a conexão e tente de novo.'
          }
          actions={[
            { label: 'Tentar de novo', onClick: reload, variant: 'primary' },
            { label: 'Ir para o pedido', href: `/pedidos/${orderId}`, variant: 'outline' },
          ]}
        />
      </ReturnFrame>
    );
  }
  if (loading || returns === null) return <ReturnSkeleton />;
  const t = returns[0];

  if (!t) {
    return (
      <ReturnFrame orderId={orderId} title="Troca ou devolução">
        <EmptyState
          title="Nenhuma troca neste pedido"
          description="Para pedir troca ou devolução, use o botão na página do pedido."
          actions={[{ label: 'Ir para o pedido', href: `/pedidos/${orderId}`, variant: 'primary' }]}
        />
      </ReturnFrame>
    );
  }

  const { etapas, atual } = returnSteps(t);
  const r = t.reversa;
  const method = t.devolverPor ?? 'correios';
  const u = t.coletaUber;
  const kindLabel = t.defeito ? 'Troca por defeito' : t.type === 'troca' ? 'Troca' : 'Devolução';
  const daysLeft = r ? daysToPost(r.validade) : 0;
  const codeExpired = daysLeft < 0;
  const canRequestAgain = t.status === 'recusada' && !!order && returnWindow(order).ok;
  const photos = new Map((order?.items ?? []).map(i => [i.sku, i.image]));

  const titles: Record<StepId | 'recusada', [string, string]> = {
    solicitada: [
      'Recebemos seu pedido',
      'A loja responde em até 1 dia útil. Você recebe a resposta por e-mail e aqui.',
    ],
    aprovada:
      method === 'uber'
        ? u
          ? [
              'O entregador está indo buscar',
              'Deixe o pacote pronto e entregue ao entregador da Uber quando ele chegar. É por nossa conta.',
            ]
          : [
              'Vamos buscar na sua casa',
              'A loja vai combinar o horário com você e mandar um entregador da Uber. Deixe as peças embaladas.',
            ]
        : method === 'loja'
          ? ['Leve as peças na loja', 'Quando puder, no horário de funcionamento. Não precisa agendar.']
          : r && codeExpired
            ? [
                'O prazo do código acabou',
                `O código dos Correios valia até ${longDate(r.validade)}. Peça um novo para a loja, é por nossa conta.`,
              ]
            : r
              ? [
                  'Leve o pacote aos Correios',
                  `Até ${longDate(r.validade)}${daysLeft > 0 ? ` (faltam ${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'})` : ', hoje é o último dia'}. O envio é por nossa conta.`,
                ]
              : ['Aprovada', 'A loja está gerando o seu código dos Correios. Ele aparece aqui e no seu e-mail.'],
    postada:
      method === 'uber'
        ? ['A caminho da loja', 'O entregador já pegou o pacote e está levando para a loja.']
        : ['A caminho da loja', 'Os Correios já estão com o seu pacote. Acompanhe o trajeto aqui embaixo.'],
    chegou: ['Chegou na loja', 'Estamos conferindo as peças e já te avisamos.'],
    concluida: [
      'Concluída',
      t.type === 'troca'
        ? 'Se a troca gerou um envio novo, o rastreio chega por e-mail e aparece no pedido.'
        : 'As peças chegaram e foram conferidas.',
    ],
    recusada: [
      isClosedReturn(t) ? 'Encerrada' : 'Não foi aprovada',
      t.motivoRecusa
        ? `Motivo: ${t.motivoRecusa.replace(/[.\s]+$/, '')}. Se não concordar, fale com a gente pelo WhatsApp.`
        : 'Se tiver dúvida sobre o motivo, fale com a gente pelo WhatsApp.',
    ],
  };
  const [h1, sub] = titles[atual];
  // Devolução: quando e como o dinheiro volta (ou que já voltou), em toda etapa.
  const money = returnMoneyText(t, {
    card: order?.payment.method === 'card',
    arrived: atual === 'chegou' || atual === 'concluida',
  });
  const showCode =
    method === 'correios' && !!r && t.status === 'aprovada' && !r.postadoEm && !r.entregueEm && !codeExpired;
  const showCourier = method === 'uber' && !!u?.trackingUrl && !u.entregueEm && t.status === 'aprovada';
  const showStore = method === 'loja' && t.status === 'aprovada' && !t.recebidaEm && !!store;

  const showTracking = method === 'correios' && !!r && (!!r.postadoEm || !!r.entregueEm || atual === 'concluida');
  // Nada a fazer nem a rastrear (pedida, recusada): as peças vão para a coluna
  // principal, que ficava vazia no computador.
  const hasTask = showCode || showCourier || showStore || showTracking;
  const pieces = (
    <>
      {t.novos?.length ? <NewPieceSection t={{ ...t, novos: t.novos }} /> : null}
      <ReturnedPieces t={t} photos={photos} />
    </>
  );

  return (
    <ReturnFrame
      orderId={orderId}
      title={h1}
      intro={
        <div className="mt-2 flex flex-col gap-1.5">
          <p className="text-[13px] text-mid">{kindLabel}</p>
          <p className="max-w-[56ch] text-[15px] leading-relaxed text-mid">{sub}</p>
          {money && <p className="max-w-[56ch] text-[15px] leading-relaxed text-ink">{money}</p>}
          {canRequestAgain && (
            <Link href={`/pedidos/${orderId}`} className="btn-outline mt-2 self-start">
              Fazer uma nova solicitação
            </Link>
          )}
        </div>
      }
    >
      <div className={RETURN_GRID}>
        <div className="flex min-w-0 flex-col gap-8">
          {atual !== 'recusada' && (
            <ol
              aria-label="Etapas da troca"
              className={`grid gap-1 ${etapas.length === 4 ? 'grid-cols-4' : 'grid-cols-5'}`}
            >
              {etapas.map((e, i) => {
                const isCurrent = e.id === atual;
                return (
                  <li key={e.id} className="relative flex flex-col items-center gap-2 text-center">
                    {i > 0 && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-[13px] right-1/2 -z-0 h-0.5 w-full ${e.feita ? 'bg-clay' : 'bg-mist'}`}
                      />
                    )}
                    <span
                      className={`relative z-10 grid h-7 w-7 place-items-center rounded-full border-2 ${
                        e.feita && !isCurrent
                          ? 'border-clay bg-clay text-paper'
                          : isCurrent
                            ? 'bg-paper border-clay text-clay'
                            : 'bg-paper border-mist text-faint'
                      }`}
                    >
                      {e.feita && !isCurrent ? (
                        <IconCheck size={12} strokeWidth={3} strokeLinejoin="miter" />
                      ) : (
                        <span className={`h-2 w-2 rounded-full ${isCurrent ? 'bg-clay' : 'bg-mist-d'}`} />
                      )}
                    </span>
                    <span className={`text-[11px] leading-tight ${e.feita ? 'font-medium text-ink' : 'text-faint'}`}>
                      {e.label}
                      {e.feita && !!e.quando && (
                        <span className="tabular-nums block font-normal text-faint">{formatDayMonth(e.quando)}</span>
                      )}
                    </span>
                    <span className="sr-only">
                      {isCurrent ? '(etapa atual)' : e.feita ? '(concluída)' : '(pendente)'}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          {showCourier && u && <CourierCard u={u} />}

          {showStore && store && <StoreCard store={store} short={short} />}

          {showCode && r && <PostCode r={r} />}

          {showCode && <HowToSend r={r} />}

          {showTracking && (
            <section aria-labelledby="rastreio-volta" className="flex flex-col gap-3">
              <h2 id="rastreio-volta" className="font-display text-[1.15rem] leading-tight font-normal text-ink">
                Rastreio da devolução
              </h2>
              <div className="border border-mist rounded-2xl p-5">
                <p className="text-xs text-faint">Correios · {r.codigoObjeto}</p>
                <div className="mt-3">
                  <TrackingTimeline trackingCode={r.codigoObjeto} carrierName="Correios" />
                </div>
              </div>
            </section>
          )}
          {!hasTask && pieces}
        </div>
        <aside aria-label="Peças e ajuda" className="flex min-w-0 flex-col gap-8">
          {hasTask && pieces}

          <section className="flex flex-col gap-3 rounded-2xl bg-warm/60 px-5 py-4 sm:flex-row sm:items-center lg:flex-col lg:items-start">
            <p className="flex-1 text-[13.5px] text-ink">Alguma dúvida sobre a troca?</p>
            {whats ? (
              <a href={whats} target="_blank" rel="noopener noreferrer" className="btn-outline self-start">
                Falar no WhatsApp
              </a>
            ) : (
              <Link href="/trocas-e-devolucoes" className="btn-outline self-start">
                Ver a política de trocas
              </Link>
            )}
          </section>
        </aside>
      </div>
    </ReturnFrame>
  );
}
