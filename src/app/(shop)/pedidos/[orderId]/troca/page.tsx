'use client';

import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { ReturnPhotos } from '@/components/order/ReturnPhotos';
import { useAuth } from '@/components/providers/AuthContext';
import { BusinessHoursCard } from '@/components/storefront/BusinessHoursCard';
import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { EmptyState } from '@/components/ui/EmptyState';
import { Thumb } from '@/components/ui/Thumb';
import { guestAccessUid, openGuestAccess } from '@/lib/auth/guestAccess.client';
import { setReturnTo } from '@/lib/auth/returnTo';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { db } from '@/lib/firebase/db';
import { aguardaServidor, ESPERA_SERVIDOR } from '@/lib/firebase/snapshot.server';
import { returnWindow } from '@/lib/returns/returnRequest';
import type { ColetaUber, DevolverPor, EtapaId } from '@/lib/returns/returnSteps';
import { diasParaPostar, etapasDaTroca } from '@/lib/returns/returnSteps';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';
import type { Order, ReturnRequest } from '@/types';

type Troca = ReturnRequest & {
  defeito?: boolean;
  fotos?: string[];
  reversa?: { codigoObjeto: string; validade: string; createdAt?: string; postadoEm?: string; entregueEm?: string };
  devolverPor?: DevolverPor;
  coletaUber?: ColetaUber;
  recebidaEm?: string;
  novos?: Array<{
    sku: string;
    productName: string;
    quantity: number;
    image?: string;
    variant: { size: string; fabric: string; color: string; colorName?: string };
  }>;
  saldoCents?: number;
  freteCents?: number;
  reenvioOrderId?: string;
  motivoRecusa?: string;
};

interface Loja {
  endereco: string;
  mapa: string;
  horario?: string;
  fuso?: string;
  fimDeAno?: string;
}

const dataLonga = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00-03:00`).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    timeZone: TIME_ZONE,
  });
const dataCurta = (iso?: string) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T12:00:00-03:00`).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        timeZone: TIME_ZONE,
      })
    : '';

/**
 * Página da troca ou devolução: em que pé está e como as peças voltam.
 * Correios: o código em destaque (com prazo e botão de copiar), como enviar
 * e o rastreio. Uber: o entregador que vai buscar. Loja: endereço e horário. O pedido mostra um resumo com o link para cá, e os
 * e-mails da troca trazem o cliente direto para esta página.
 */
export default function TrocaPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const { buyer: user, loading } = useAuth();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [trocas, setTrocas] = useState<Troca[] | null>(null);
  const [erro, setErro] = useState(false);
  const [whats, setWhats] = useState<string | null>(null);
  const [loja, setLoja] = useState<Loja | null>(null);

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
    const viaPedido = () => router.replace(`/pedidos/${orderId}?acesso=${encodeURIComponent(token)}`);
    if (user) {
      if (uid !== user.uid) {
        viaPedido();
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
        accessTimer.current = setTimeout(viaPedido, 10_000);
      })
      .catch(viaPedido);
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
      router.replace('/entrar');
    }
  }, [user, loading, opening, router]);

  useEffect(() => {
    if (!user || !orderId) return;
    const offOrder = onSnapshot(
      doc(db, 'orders', orderId),
      s => setOrder(s.exists() ? ({ id: s.id, ...s.data() } as Order) : null),
      () => setOrder(null),
    );
    const offTrocas = onSnapshot(
      query(collection(db, 'returns'), where('orderId', '==', orderId), where('userId', '==', user.uid)),
      // Sem as mudanças de metadados, o vazio que a página do pedido já deixou
      // no cache, confirmado pelo servidor, não gerava evento: esqueleto eterno.
      ESPERA_SERVIDOR,
      s => {
        // Troca recém-pedida vem pela API: o cache local ainda não a tem.
        if (aguardaServidor(s.empty, s)) return;
        setErro(false);
        setTrocas(
          s.docs.map(d => ({ id: d.id, ...d.data() }) as Troca).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
        );
      },
      () => setErro(true),
    );
    return () => {
      offOrder();
      offTrocas();
    };
  }, [user, orderId]);

  useEffect(() => {
    fetchPublicSettings()
      .then(d => {
        const url = storeWhatsapp(d);
        const rua = [
          `${d.storeAddress ?? ''}${d.storeNumber ? `, ${d.storeNumber}` : ''}`,
          d.storeNeighborhood,
          d.storeCity,
        ]
          .filter(Boolean)
          .join(', ');
        if (d.storeAddress) {
          setLoja({
            endereco: rua,
            mapa: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${rua} ${d.storeState ?? ''}`)}`,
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
  const voltar = (
    <Link
      href={`/pedidos/${orderId}`}
      className="group -my-3 inline-flex min-h-11 items-center gap-1.5 self-start text-[13px] text-mid transition-colors hover:text-ink"
    >
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        className="transition-transform duration-150 group-hover:-translate-x-0.5"
      >
        <path d="M15 18l-6-6 6-6" />
      </svg>
      Pedido #{short}
    </Link>
  );

  if (erro && trocas === null) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10 sm:px-6">
        {voltar}
        <EmptyState
          title="Não conseguimos carregar a troca"
          description="Verifique a conexão e tente de novo."
          actions={[
            { label: 'Tentar de novo', onClick: () => window.location.reload(), variant: 'primary' },
            { label: 'Ir para o pedido', href: `/pedidos/${orderId}`, variant: 'outline' },
          ]}
        />
      </div>
    );
  }
  if (loading || trocas === null) return <TrocaSkeleton />;
  const t = trocas[0];

  if (!t) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10 sm:px-6">
        {voltar}
        <EmptyState
          title="Nenhuma troca neste pedido"
          description="Para pedir troca ou devolução, use o botão na página do pedido."
          actions={[{ label: 'Ir para o pedido', href: `/pedidos/${orderId}`, variant: 'primary' }]}
        />
      </div>
    );
  }

  const { etapas, atual } = etapasDaTroca(t);
  const r = t.reversa;
  const por = t.devolverPor ?? 'correios';
  const u = t.coletaUber;
  const tipo = t.defeito ? 'Troca por defeito' : t.type === 'troca' ? 'Troca' : 'Devolução';
  const dias = r ? diasParaPostar(r.validade) : 0;
  const podeNovo = t.status === 'recusada' && !!order && returnWindow(order).ok;
  const fotos = new Map((order?.items ?? []).map(i => [i.sku, i.image]));

  const titulo: Record<EtapaId | 'recusada', [string, string]> = {
    solicitada: [
      'Recebemos seu pedido',
      'A loja responde em até 1 dia útil. Você recebe a resposta por e-mail e aqui.',
    ],
    aprovada:
      por === 'uber'
        ? u
          ? [
              'O entregador está indo buscar',
              'Deixe o pacote pronto e entregue ao entregador da Uber quando ele chegar. É por nossa conta.',
            ]
          : [
              'Vamos buscar na sua casa',
              'A loja vai combinar o horário com você e mandar um entregador da Uber. Deixe as peças embaladas.',
            ]
        : por === 'loja'
          ? ['Leve as peças na loja', 'Quando puder, no horário de funcionamento. Não precisa agendar.']
          : r
            ? [
                'Leve o pacote aos Correios',
                `Até ${dataLonga(r.validade)}${dias > 0 ? ` (faltam ${dias} ${dias === 1 ? 'dia' : 'dias'})` : ', hoje é o último dia'}. O envio é por nossa conta.`,
              ]
            : ['Aprovada', 'A loja está gerando o seu código dos Correios. Ele aparece aqui e no seu e-mail.'],
    postada:
      por === 'uber'
        ? ['A caminho da loja', 'O entregador já pegou o pacote e está levando para a loja.']
        : ['A caminho da loja', 'Os Correios já estão com o seu pacote. Acompanhe o trajeto aqui embaixo.'],
    chegou: ['Chegou na loja', 'Estamos conferindo as peças e já te avisamos.'],
    concluida: [
      'Concluída',
      t.type === 'troca'
        ? 'Se a troca gerou um envio novo, o rastreio chega por e-mail e aparece no pedido.'
        : 'O valor volta pelo mesmo meio de pagamento da compra.',
    ],
    recusada: [
      'Não foi aprovada',
      t.motivoRecusa
        ? `Motivo: ${t.motivoRecusa.replace(/[.\s]+$/, '')}. Se não concordar, fale com a gente pelo WhatsApp.`
        : 'Se tiver dúvida sobre o motivo, fale com a gente pelo WhatsApp.',
    ],
  };
  const [h1, sub] = titulo[atual];
  const mostraCodigo = por === 'correios' && !!r && t.status === 'aprovada' && !r.postadoEm && !r.entregueEm;
  const mostraEntregador = por === 'uber' && !!u?.trackingUrl && !u.entregueEm && t.status === 'aprovada';
  const mostraLoja = por === 'loja' && t.status === 'aprovada' && !t.recebidaEm && !!loja;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      {voltar}

      <header className="flex flex-col gap-2">
        <p className="text-[10.5px] font-bold tracking-[0.14em] text-clay uppercase">
          {tipo} · pedido #{short}
        </p>
        <h1 className="font-display text-[2rem] leading-tight text-balance text-ink sm:text-[2.4rem]">{h1}</h1>
        <p className="max-w-[56ch] text-[15px] leading-relaxed text-mid">{sub}</p>
        {podeNovo && (
          <Link href={`/pedidos/${orderId}`} className="btn-outline mt-2 self-start">
            Fazer uma nova solicitação
          </Link>
        )}
      </header>

      {atual !== 'recusada' && (
        <ol
          aria-label="Etapas da troca"
          className={`grid gap-1 ${etapas.length === 4 ? 'grid-cols-4' : 'grid-cols-5'}`}
        >
          {etapas.map((e, i) => {
            const isAtual = e.id === atual;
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
                    e.feita && !isAtual
                      ? 'border-clay bg-clay text-paper'
                      : isAtual
                        ? 'bg-paper border-clay text-clay'
                        : 'bg-paper border-mist text-faint'
                  }`}
                >
                  {e.feita && !isAtual ? (
                    <svg
                      aria-hidden="true"
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    <span className={`h-2 w-2 rounded-full ${isAtual ? 'bg-clay' : 'bg-mist-d'}`} />
                  )}
                </span>
                <span className={`text-[11px] leading-tight ${e.feita ? 'font-medium text-ink' : 'text-faint'}`}>
                  {e.label}
                  {e.feita && e.quando && (
                    <span className="tabular-nums block font-normal text-faint">{dataCurta(e.quando)}</span>
                  )}
                </span>
                <span className="sr-only">{isAtual ? '(etapa atual)' : e.feita ? '(concluída)' : '(pendente)'}</span>
              </li>
            );
          })}
        </ol>
      )}

      {mostraEntregador && u && (
        <section
          aria-label="Entregador da Uber"
          className="border border-mist flex flex-col gap-4 rounded-3xl bg-warm/60 p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">Coleta pela Uber</p>
            <p className="mt-1 text-[15px] leading-snug text-ink">
              {u.coletadoEm ? 'O pacote está a caminho da loja.' : 'Veja no mapa quando o entregador vai chegar.'}
            </p>
          </div>
          <a
            href={u.trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay active:scale-[0.98]"
          >
            Acompanhar o entregador
            <span className="sr-only">(abre em outra aba)</span>
          </a>
        </section>
      )}

      {mostraLoja && loja && (
        <section aria-labelledby="onde-entregar" className="flex flex-col gap-3">
          <h2 id="onde-entregar" className="text-xs font-bold tracking-[0.15em] text-faint uppercase">
            Onde entregar
          </h2>
          <div className="border border-mist flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center">
            <p className="flex-1 text-[15px] leading-snug text-ink">{loja.endereco}</p>
            <a
              href={loja.mapa}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline self-start sm:self-auto"
            >
              Ver no mapa
            </a>
          </div>
          {loja.horario && (
            <BusinessHoursCard businessHours={loja.horario} timezone={loja.fuso} holidayHours={loja.fimDeAno} />
          )}
          <p className="text-[12.5px] leading-relaxed text-faint">
            Leve as peças embaladas e diga o número do pedido (#{short}) no balcão.
          </p>
        </section>
      )}

      {mostraCodigo && r && (
        <section
          aria-label="Código de postagem"
          className="flex flex-col gap-4 rounded-3xl border-2 border-dashed border-clay-l/60 bg-warm/60 p-5 sm:p-7"
        >
          <div className="flex flex-col gap-1">
            <p className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">
              Código de postagem dos Correios
            </p>
            <p className="font-mono text-[1.6rem] font-bold tracking-[0.08em] break-all text-ink select-all sm:text-[2rem]">
              {r.codigoObjeto}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <CopiarCodigo code={r.codigoObjeto} />
            <p className="text-[13px] text-mid">
              Válido até <strong className="font-semibold text-ink">{dataCurta(r.validade)}</strong>
            </p>
          </div>
          <p className="text-[12.5px] leading-relaxed text-faint">
            Os Correios também mandaram este código para o seu e-mail. Não precisa imprimir nada.
          </p>
        </section>
      )}

      {mostraCodigo && (
        <section aria-labelledby="como-enviar" className="flex flex-col gap-4">
          <h2 id="como-enviar" className="text-xs font-bold tracking-[0.15em] text-faint uppercase">
            Como enviar
          </h2>
          <ol className="flex flex-col gap-4">
            {[
              [
                'Embale as peças',
                'Em qualquer caixa ou saco bem fechado. Se ainda tiver a etiqueta e a embalagem original, melhor.',
              ],
              ['Leve a uma agência dos Correios', `Qualquer agência do Brasil, até ${dataCurta(r?.validade)}.`],
              [
                'Informe o código no balcão',
                'O atendente imprime a etiqueta. Você não paga nada e recebe o comprovante.',
              ],
            ].map(([titulo, texto], i) => (
              <li key={titulo} className="grid grid-cols-[28px_1fr] gap-3">
                <span className="tabular-nums grid h-7 w-7 place-items-center rounded-full bg-ink text-[12px] font-bold text-paper">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-ink">{titulo}</p>
                  <p className="text-[13.5px] leading-relaxed text-mid">{texto}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {por === 'correios' && r && (r.postadoEm || r.entregueEm || atual === 'concluida') && (
        <section aria-labelledby="rastreio-volta" className="flex flex-col gap-3">
          <h2 id="rastreio-volta" className="text-xs font-bold tracking-[0.15em] text-faint uppercase">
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

      {t.novos?.length ? (
        <section aria-labelledby="peca-nova" className="flex flex-col gap-3">
          <h2 id="peca-nova" className="text-xs font-bold tracking-[0.15em] text-faint uppercase">
            Peça nova
          </h2>
          <ul className="border border-mist divide-y divide-mist rounded-2xl">
            {t.novos.map(n => (
              <li key={n.sku} className="flex items-center gap-3 p-4">
                {n.image ? (
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                    <Thumb src={n.image} sizes="48px" />
                  </span>
                ) : (
                  <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg bg-warm" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-snug text-ink">{n.productName}</p>
                  <p className="text-[12.5px] text-faint">{variantLabel(n.variant)}</p>
                </div>
                <span className="tabular-nums shrink-0 text-[13px] text-mid">{n.quantity}×</span>
              </li>
            ))}
          </ul>
          <p className="text-[13.5px] leading-relaxed text-mid">
            {(t.saldoCents ?? 0) > 0 ? (
              <>
                Diferença e frete do novo envio: <strong className="text-ink">{formatCurrency(t.saldoCents!)}</strong>.{' '}
                {t.reenvioOrderId ? (
                  <Link
                    href={`/pedidos/${t.reenvioOrderId}`}
                    className="font-semibold text-clay underline underline-offset-2"
                  >
                    Pagar por PIX
                  </Link>
                ) : (
                  'O PIX aparece aqui quando a troca for aprovada.'
                )}
              </>
            ) : (t.saldoCents ?? 0) < 0 ? (
              <>
                A peça nova sai mais barata: devolvemos{' '}
                <strong className="text-ink">{formatCurrency(-t.saldoCents!)}</strong> por PIX quando as peças chegarem.
              </>
            ) : (
              'Sem custo para você.'
            )}{' '}
            Ela é enviada assim que as peças antigas chegarem e forem conferidas.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="pecas" className="flex flex-col gap-3">
        <h2 id="pecas" className="text-xs font-bold tracking-[0.15em] text-faint uppercase">
          {t.type === 'troca' ? 'Peças que voltam' : 'Peças devolvidas'}
        </h2>
        <ul className="border border-mist divide-y divide-mist rounded-2xl">
          {t.items.map(i => {
            const foto = fotos.get(i.sku);
            const v = variantLabel(i.variant);
            return (
              <li key={i.sku} className="flex items-center gap-3 p-4">
                {foto ? (
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                    <Thumb src={foto} sizes="48px" />
                  </span>
                ) : (
                  <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg bg-warm" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-snug text-ink">{i.productName}</p>
                  {v && <p className="text-[12.5px] text-faint">{v}</p>}
                </div>
                <span className="tabular-nums shrink-0 text-[13px] text-mid">{i.quantity}×</span>
              </li>
            );
          })}
        </ul>
        <ReturnPhotos paths={t.fotos} />
        {t.reason && t.reason !== 'Desistiu da compra.' && (
          <p className="text-[13.5px] leading-relaxed text-mid">
            <span className="text-faint">Motivo:</span> {t.reason}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-warm/60 px-5 py-4 sm:flex-row sm:items-center">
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
    </div>
  );
}

function CopiarCodigo({ code }: { code: string }) {
  // Clicar de novo reinicia o tempo; o aviso vai na região viva abaixo.
  const { copied, failed, message, copy } = useCopyStatus(1800);
  const state = copied ? 'copied' : failed ? 'failed' : 'idle';
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          await copy(code, 'code', { ok: 'Código copiado', fail: 'Não deu para copiar. Selecione o código e copie.' });
        }}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay active:scale-[0.98]"
      >
        {state === 'copied' && (
          <svg
            aria-hidden="true"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-fade-in"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
        {state === 'copied' ? 'Código copiado' : state === 'failed' ? 'Selecione e copie' : 'Copiar código'}
      </button>
      <CopyStatus message={message} />
    </>
  );
}

/** Esqueleto na mesma coluna estreita da página da troca (o do pedido era largo e com outra forma). */
function TrocaSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando a troca"
      className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10"
    >
      <span className="skeleton h-4 w-28" />
      <div className="flex flex-col gap-2">
        <span className="skeleton h-3 w-40" />
        <span className="skeleton h-9 w-3/4 sm:h-11" />
        <span className="skeleton h-4 w-full max-w-[56ch]" />
      </div>
      <div className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="flex flex-col items-center gap-2">
            <span className="skeleton h-7 w-7 !rounded-full" />
            <span className="skeleton h-2.5 w-12" />
          </div>
        ))}
      </div>
      <span className="skeleton h-40 !rounded-3xl" />
    </div>
  );
}
