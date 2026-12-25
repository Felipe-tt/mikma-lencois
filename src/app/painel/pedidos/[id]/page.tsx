'use client';

import { doc, onSnapshot, deleteDoc, getDoc } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CorreiosLabelCard, type PrePostagemView } from '@/components/painel/CorreiosLabelCard';
import { DinheiroDevolvido } from '@/components/painel/DinheiroDevolvido';
import { FronhaTrocada } from '@/components/painel/FronhaTrocada';
import { NfeCard } from '@/components/painel/NfeCard';
import { NotasDevolucao } from '@/components/painel/NotasDevolucao';
import { PedidoSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { PecasDoPacote } from '@/components/painel/PecasDoPacote';
import { RegisterReturnModal } from '@/components/painel/RegisterReturnModal';
import { RiskCard } from '@/components/painel/RiskCard';
import { useAuth } from '@/components/providers/AuthContext';
import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { UberDeliveryProof, UberRefunds } from '@/components/tracking/UberDeliveryProof';
import { UberReturnCard, UberCostCard, UberRefundRequest } from '@/components/tracking/UberPanelCards';
import { UberTracking } from '@/components/tracking/UberTracking';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import {
  IconTruck,
  IconProducts,
  IconBox,
  IconMaintenance,
  IconUser,
  IconCard,
  IconPin,
  IconClock,
  IconHourglass,
  IconCheck,
  IconMoney,
  IconTrophy,
  IconAlert,
  IconX,
  IconPrint,
  IconExchange,
} from '@/components/ui/Icon';
import { SwapText } from '@/components/ui/SwapText';
import { Thumb } from '@/components/ui/Thumb';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { db } from '@/lib/firebase/db';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { useUberSync } from '@/lib/hooks/useUberSync';
import { CUSTOS_COLLECTION, CUSTOS_DOC } from '@/lib/orders/constants';
import { comCustosInternos, pagoPorFora } from '@/lib/orders/custosInternos';
import { juntarTimeline } from '@/lib/orders/timelineInterna';
import type { CustosInternos } from '@/lib/orders/types';
import { callApi } from '@/lib/platform/callApi';
import { fetchCustomerPii } from '@/lib/platform/pii.client';
import { formatKeepingCaret } from '@/lib/shared/maskInput';
import { maskCep, maskPhone } from '@/lib/shared/masks';
import { plural } from '@/lib/shared/plural';
import { toAddress, streetLine } from '@/lib/shipping/address';
import {
  carrierNameVendor,
  trackingUrl,
  isCorreios,
  isManualDispatch,
  isValidTrackingCodeFor,
} from '@/lib/shipping/carriers';
import { formatCurrency, formatQuando as quando } from '@/lib/utils/format';
import type { Order, User } from '@/types';

const STATUS_LABELS: Record<Order['status'], string> = {
  pending_payment: 'Esperando pagamento',
  payment_expired: 'PIX venceu sem pagar',
  paid: 'Pago',
  preparing: 'Separando',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};
const STATUS_BADGE: Record<Order['status'], string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled bg-warm',
};
const STATUS_NEXT: Partial<Record<Order['status'], Order['status']>> = {
  paid: 'preparing',
  preparing: 'shipped',
  shipped: 'delivered',
};
const TIMELINE_LABEL: Record<string, string> = {
  created: 'Pedido criado',
  payment_initiated: 'Pagamento iniciado',
  payment_confirmed: 'Pagamento confirmado',
  payment_expired: 'PIX expirou sem pagamento',
  payment_failed: 'Pagamento recusado',
  pending_payment: 'Aguardando pagamento',
  paid: 'Pagamento recebido',
  preparing: 'Começou a separar o pedido',
  shipped: 'Pedido despachado',
  delivery_cancelled: 'Entrega cancelada, remetente corrigiu',
  cancel_requested: 'Cliente pediu para desistir da compra',
  cancel_withdrawn: 'Cliente decidiu manter o pedido',
  delivered: 'Pedido entregue ao cliente',
  cancelled: 'Pedido cancelado',
};

const TIMELINE_ICON_COMP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  created: IconProducts,
  payment_initiated: IconHourglass,
  payment_confirmed: IconCheck,
  payment_expired: IconClock,
  payment_failed: IconX,
  pending_payment: IconHourglass,
  paid: IconMoney,
  preparing: IconBox,
  shipped: IconTruck,
  delivery_cancelled: IconAlert,
  cancel_requested: IconAlert,
  cancel_withdrawn: IconCheck,
  delivered: IconTrophy,
  cancelled: IconX,
};

// Mesma paleta dos badges de status do pedido (.badge-paid, .badge-shipped
// etc. em globals.css) — fundo pastel + texto colorido, não círculo sólido
// com ícone branco. Mantém a timeline visualmente ligada ao resto da tela
// (o badge de status grande no topo usa exatamente essas mesmas cores),
// em vez de introduzir uma paleta nova que não existe em nenhum outro
// lugar do app.
const TIMELINE_TONE: Record<string, string> = {
  created:
    'bg-stone-100 text-stone-500 border-stone-200/80 dark:bg-stone-500/10 dark:text-stone-400 dark:border-stone-500/30',
  payment_initiated:
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30',
  payment_confirmed:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  payment_expired:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  payment_failed:
    'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
  pending_payment:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  preparing:
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30',
  shipped:
    'bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/30',
  delivery_cancelled:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  cancel_requested:
    'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
  cancel_withdrawn:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  delivered:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  cancelled: 'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
};
const TIMELINE_TONE_MUTED = 'bg-warm text-faint border-mist';

function timelineLabel(status: string, order: Order): string {
  if (status === 'payment_initiated') {
    return order.payment.method === 'card' ? 'Checkout de cartão iniciado' : 'PIX gerado, cliente viu o QR code';
  }
  return TIMELINE_LABEL[status] ?? status;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    return new Date((value as { seconds: number }).seconds * 1000);
  }
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatDateTime(value: unknown): string {
  const d = toDate(value);
  if (!d) return '-';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return String(value);
  }
}

/** Seta dos blocos que abrem e fecham. O "⌄" de texto ficava alto, fora do
 *  centro da linha, e cada fonte desenhava de um jeito. */
function Chevron({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`text-faint transition-transform duration-200 ease-out group-open:rotate-180 motion-reduce:transition-none ${className}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function Row({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-warm py-2.5 last:border-0">
      <span className="shrink-0 text-[15px] text-faint sm:text-[13px]">{label}</span>
      <span
        className={`text-right text-[15px] text-ink sm:text-[14px] ${mono ? 'font-mono text-[13px] break-all sm:text-[12px]' : 'font-medium'}`}
      >
        {value}
      </span>
    </div>
  );
}

const CARD_ICONS: Record<string, React.FC<{ size?: number; className?: string }>> = {
  user: IconUser,
  card: IconCard,
  pin: IconPin,
  truck: IconTruck,
  clock: IconClock,
  box: IconProducts,
};

function Card({
  title,
  icon,
  hint,
  children,
}: {
  title: string;
  icon: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const IconComp = CARD_ICONS[icon];
  return (
    <section className="bg-paper border border-mist overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
        {IconComp && <IconComp size={16} className="shrink-0 text-clay" />}
        <h2 className="font-sans text-[15px] font-semibold text-ink">{title}</h2>
        {hint && <span className="ml-auto text-[13px] text-faint sm:text-[12px]">{hint}</span>}
      </div>
      <div className="px-5 pb-3">{children}</div>
    </section>
  );
}

// Caminho normal de um pedido, do pagamento à entrega.
const PASSOS: Array<{ status: Order['status']; label: string }> = [
  { status: 'paid', label: 'Pago' },
  { status: 'preparing', label: 'Separando' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];

/** Em que passo o pedido está, em bolinhas: o seller vê de relance o que já foi e o que falta. */
function Passos({ status }: { status: Order['status'] }) {
  const atual = PASSOS.findIndex(p => p.status === status);
  if (atual < 0) return null;
  return (
    <ol aria-label="Andamento do pedido" className="flex items-start">
      {PASSOS.map((p, i) => {
        // Entregue é o fim: o último passo já aparece como feito.
        const fim = status === 'delivered';
        const feito = i < atual || (fim && i === atual),
          agora = i === atual;
        return (
          <li
            key={p.status}
            aria-current={agora ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 right-1/2 h-0.5 w-full ${i <= atual ? 'bg-clay' : 'bg-mist'}`}
              />
            )}
            <span
              className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold sm:text-[12px] ${
                feito
                  ? 'bg-clay text-paper'
                  : agora
                    ? 'bg-clay text-paper ring-4 ring-clay/20'
                    : 'border border-mist bg-warm text-faint'
              }`}
            >
              {feito ? <IconCheck size={13} /> : i + 1}
            </span>
            <span
              className={`text-center text-[15px] leading-tight sm:text-[12px] ${agora ? 'font-bold text-ink' : feito ? 'font-medium text-mid' : 'text-faint'}`}
            >
              {p.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function PainelPedidoDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useAuth();
  const router = useRouter();
  const [pedido, setOrder] = useState<Order | null>(null);
  // Custos do frete e da Uber ficam fora do pedido (o cliente lê o pedido):
  // orders/{id}/interno/custos, só a equipe lê. Pedido antigo os tem no pedido.
  const [custos, setCustos] = useState<CustosInternos | null>(null);
  // Notas da equipe no histórico e quem marcou o pagamento também ficam lá.
  const order = useMemo((): Order | null => {
    if (!pedido) return null;
    const timeline = juntarTimeline(pedido.timeline, custos?.timeline as Order['timeline']);
    const payment = {
      ...pedido.payment,
      ...(custos?.confirmedManuallyBy ? { confirmedManuallyBy: custos.confirmedManuallyBy } : {}),
      ...(custos?.confirmedManuallyNote ? { confirmedManuallyNote: custos.confirmedManuallyNote } : {}),
    } as Order['payment'];
    return { ...pedido, payment, timeline, delivery: comCustosInternos(pedido.delivery, custos) };
  }, [pedido, custos]);
  // Certificado da nota fiscal importado? (settings guarda só a validade)
  const hasNfeCert = !!useStoreSettings().data?.nfeCertificado;
  useUberSync(
    order?.id,
    order?.delivery?.carrier === 'uber_direct' && !!order.delivery.uberDirectDeliveryId && order.status === 'shipped',
    user,
  );
  const [customer, setCustomer] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [trackingCode, setTrackingCode] = useState('');
  // Código da etiqueta gerada aqui: já entra no campo do despacho (e sai se a
  // etiqueta for cancelada). Estável, para o efeito do cartão não repetir.
  const setTrackingFromLabel = useCallback((code: string) => setTrackingCode(code), []);
  const [pasteFailed, setPasteFailed] = useState(false);
  // "Colado" no lugar de "Colar" por 1,5 s: antes o toque não dava sinal
  // nenhum e a pessoa colava de novo para ter certeza.
  const [pasted, setPasted] = useState(false);
  const pastedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (pastedTimer.current) clearTimeout(pastedTimer.current);
    },
    [],
  );
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [restocking, setRestocking] = useState(false);
  const [restockError, setRestockError] = useState<string | null>(null);
  const { copied, message: copyMessage, copy: copyWithStatus } = useCopyStatus();
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [cancellingDelivery, setCancellingDelivery] = useState(false);
  const [cancelDeliveryError, setCancelDeliveryError] = useState<string | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [keepError, setKeepError] = useState<string | null>(null);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);
  const [simulatingPayment, setSimulatingPayment] = useState(false);
  const [simulatePaymentError, setSimulatePaymentError] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [markPaidError, setMarkPaidError] = useState<string | null>(null);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnRegistered, setReturnRegistered] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!user || (user.role !== 'seller' && user.role !== 'admin')) {
      router.push('/entrar');
      return;
    }
    return onSnapshot(
      doc(db, 'orders', id),
      snap => {
        if (snap.exists()) {
          const raw = snap.data();

          // Converte qualquer Firestore Timestamp para ISO string
          function normalizeDate(v: unknown): string | undefined {
            if (!v) return undefined;
            if (typeof v === 'object' && v !== null && 'seconds' in v) {
              return new Date((v as { seconds: number }).seconds * 1000).toISOString();
            }
            if (typeof v === 'string') return v;
            return undefined;
          }

          const o: Order = {
            id: snap.id,
            ...raw,
            createdAt: normalizeDate(raw.createdAt) ?? '',
            updatedAt: normalizeDate(raw.updatedAt),
            payment: raw.payment
              ? {
                  ...raw.payment,
                  paidAt: normalizeDate(raw.payment.paidAt),
                  lateCaptureAt: normalizeDate(raw.payment.lateCaptureAt),
                  refundedAt: normalizeDate(raw.payment.refundedAt),
                }
              : raw.payment,
            delivery: raw.delivery
              ? {
                  ...raw.delivery,
                  dispatchedAt: normalizeDate(raw.delivery.dispatchedAt),
                  estimatedDelivery: normalizeDate(raw.delivery.estimatedDelivery),
                }
              : raw.delivery,
            timeline: (raw.timeline ?? []).map((ev: Record<string, unknown>) => ({
              ...ev,
              at: normalizeDate(ev.at) ?? '',
            })),
          } as Order;

          setOrder(o);
        }
        setLoading(false);
      },
      err => {
        // Sem isso, falha de rede ou de permissão deixava o esqueleto na tela para sempre.
        console.error('[painel/pedido] onSnapshot:', err);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, [id, user, router]);

  useEffect(() => {
    if (!user || (user.role !== 'seller' && user.role !== 'admin')) return;
    return onSnapshot(
      doc(db, 'orders', id, CUSTOS_COLLECTION, CUSTOS_DOC),
      snap => setCustos((snap.data() as CustosInternos | undefined) ?? null),
      err => console.error('[painel/pedido] custos:', err),
    );
  }, [id, user]);

  // Cliente buscado uma vez por pedido, não a cada snapshot (antes cada
  // mudança de status refazia a leitura do usuário).
  const orderUserId = order?.userId;
  const [piiFailed, setPiiFailed] = useState(false);
  useEffect(() => {
    if (!orderUserId) return;
    let alive = true;
    // CPF e telefone vêm da API (criptografados no banco, ver lib/platform/piiCrypto.ts).
    // Falha (inclusive o teto de consultas por hora) não vira "Não informado".
    const pii = user ? fetchCustomerPii(user, orderUserId).catch(() => null) : Promise.resolve({ cpf: '', phone: '' });
    Promise.all([getDoc(doc(db, 'users', orderUserId)), pii])
      .then(([uSnap, p]) => {
        if (!alive || !uSnap.exists()) return;
        setPiiFailed(p === null);
        const ur: Record<string, unknown> = { ...uSnap.data(), cpf: p?.cpf ?? '', phone: p?.phone ?? '' };
        const toIso = (v: unknown) =>
          typeof v === 'object' && v !== null && 'seconds' in v
            ? new Date((v as { seconds: number }).seconds * 1000).toISOString()
            : typeof v === 'string'
              ? v
              : undefined;
        setCustomer({
          uid: uSnap.id,
          ...ur,
          createdAt: toIso(ur.createdAt) ?? '',
          updatedAt: toIso(ur.updatedAt),
        } as User);
      })
      .catch(err => {
        // Não deixa uma falha ao buscar dados do cliente travar a tela
        // inteira, o pedido em si já carregou e pode ser exibido.
        console.error('Erro ao buscar dados do cliente:', err);
      });
    return () => {
      alive = false;
    };
  }, [orderUserId, user]);

  // Só mostra "copiado" se copiou mesmo (sem permissão ou fora de HTTPS a
  // cópia falha, e antes o botão dizia que tinha copiado assim mesmo).
  // O aviso ao leitor de tela vai no <CopyStatus> (região viva própria).
  async function copy(text: string, key: string) {
    if (!(await copyWithStatus(text, key, { ok: COPY_MSG[key] ?? 'Copiado' }))) {
      void confirmDialog({ message: 'Não deu para copiar.', detail: text, alertOnly: true });
    }
  }

  async function simulatePayment() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'Simular pagamento deste PIX?',
      detail:
        'Isso confirma o pedido como pago sem nenhum PIX real. Só funciona porque este pedido foi criado em modo de teste; nunca aparece em pedidos reais.',
      confirmLabel: 'Simular pagamento',
    });
    if (!confirmed) return;

    setSimulatingPayment(true);
    setSimulatePaymentError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${id}/simulate-payment`, { method: 'POST' });
      if (!res.ok) {
        setSimulatePaymentError(data.error ?? 'Não foi possível simular o pagamento.');
        return;
      }
      // O webhook real da AbacatePay confirma o pedido em alguns segundos;
      // o listener onSnapshot já ativo na página atualiza a tela sozinho
      // quando isso acontecer, sem precisar de refresh manual.
    } catch {
      setSimulatePaymentError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setSimulatingPayment(false);
    }
  }

  async function markPaidManually() {
    if (!order) return;
    const { confirmed: hasNote, value: note } = await confirmDialog({
      message: 'Confirmar pagamento por fora',
      detail:
        'Descreva como o cliente pagou (aparece no registro do pedido, pra você lembrar depois). Ex: "Dinheiro na retirada", "Transferência direto pro vendedor", "Combinado por WhatsApp".',
      withInput: true,
      inputPlaceholder: 'Como o cliente pagou?',
      confirmLabel: 'Continuar',
    });
    if (!hasNote || !note?.trim()) {
      if (hasNote) await confirmDialog({ message: 'Descreva como o pagamento foi feito.', alertOnly: true });
      return;
    }

    const { confirmed } = await confirmDialog({
      message: 'Marcar este pedido como pago?',
      detail: `"${note.trim()}" — isso confirma o pedido, debita o estoque e envia o e-mail de confirmação pro cliente, exatamente como um pagamento pela AbacatePay. Use só quando o dinheiro já estiver garantido.`,
      confirmLabel: 'Marcar como pago',
      variant: 'danger',
    });
    if (!confirmed) return;

    setMarkingPaid(true);
    setMarkPaidError(null);
    try {
      const send = (force: boolean) =>
        callApi(`/api/orders/${id}/mark-paid-manually`, { method: 'POST', body: { note: note.trim(), force } });
      let { res, data } = await send(false);
      // PIX expirado: a reserva já tinha sido liberada e o item pode ter
      // sido vendido pra outra pessoa nesse meio tempo.
      if (res.status === 409 && data.code === 'INSUFFICIENT_STOCK') {
        const { confirmed: force } = await confirmDialog({
          message: 'Estoque insuficiente',
          detail:
            'O PIX deste pedido venceu e a reserva foi liberada. Parte dos itens já não tem estoque livre (pode ter sido vendida pra outro cliente). Se confirmar, o estoque fica negativo e você precisa repor ou ajustar outro pedido.',
          confirmLabel: 'Marcar como pago mesmo assim',
          variant: 'danger',
        });
        if (!force) return;
        ({ res, data } = await send(true));
      }
      if (!res.ok) {
        setMarkPaidError(data.error ?? 'Não foi possível confirmar o pagamento.');
        return;
      }
      // onSnapshot já ativo na página atualiza a tela sozinho.
    } catch {
      setMarkPaidError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setMarkingPaid(false);
    }
  }

  async function advanceStatus() {
    if (!order) return;
    const next = STATUS_NEXT[order.status];
    if (!next) return;

    // Despacho manual (Correios/Jadlog): confirma antes,
    // porque clicar aqui já dispara o e-mail de "pedido enviado" pro cliente,
    // mesmo que o pacote não tenha sido postado de verdade ainda.
    if (order.status === 'preparing' && trackingCode.trim()) {
      const { confirmed } = await confirmDialog({
        message: 'Confirmar despacho?',
        detail: `O cliente recebe o e-mail de "pedido enviado" com o código ${trackingCode.trim()}. Só confirme depois de já ter postado de verdade.`,
        confirmLabel: 'Já postei, confirmar',
      });
      if (!confirmed) return;
    }

    setUpdating(true);
    try {
      const { res, data } = await callApi(`/api/orders/${id}/update-status`, {
        method: 'POST',
        body: { fromStatus: order?.status, ...(trackingCode ? { trackingCode } : {}) },
      });
      if (!res.ok) {
        await confirmDialog({
          message: data.error ?? 'Erro ao atualizar status',
          alertOnly: true,
        });
      }
    } catch {
      await confirmDialog({ message: 'Sem conexão. O status não foi alterado, tente de novo.', alertOnly: true });
    } finally {
      setUpdating(false);
    }
  }

  async function dispatchDelivery(forceOverspend = false) {
    if (!order) return;
    setUpdating(true);
    setDispatchError(null);
    try {
      const carrier =
        (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier ?? 'correios_pac';
      const { res, data } = await callApi<{ message: string; trackingCode: string }>('/api/delivery', {
        method: 'POST',
        body: { orderId: order.id, carrier, ...(forceOverspend ? { forceOverspend: true } : {}) },
      });
      if (!res.ok) {
        // Uber Direct: custo recotado no despacho ficou acima da margem
        // tolerada, o backend bloqueou de propósito. Pergunta ao vendedor
        // se quer confirmar mesmo assim antes de cobrar o cartão.
        if (data.error === 'overspend_confirmation_required') {
          const { confirmed } = await confirmDialog({
            message: 'Custo da Uber Direct acima do cotado no checkout',
            detail: data.message,
            confirmLabel: 'Despachar mesmo assim',
            variant: 'danger',
          });
          if (confirmed) {
            setUpdating(false);
            return dispatchDelivery(true);
          }
          return;
        }
        setDispatchError(data.error || 'Não foi possível despachar este pedido. Tente novamente.');
        return;
      }
      if (data.trackingCode) setTrackingCode(data.trackingCode);
    } catch {
      setDispatchError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setUpdating(false);
    }
  }

  async function cancelDelivery() {
    if (!order) return;
    const { confirmed: hasReason, value: reason } = await confirmDialog({
      message: 'Por que cancelar a entrega?',
      detail: 'Escreva o motivo. Ele fica guardado no histórico do pedido.',
      withInput: true,
      inputPlaceholder: 'Ex: etiqueta gerada com endereço errado',
      confirmLabel: 'Continuar',
    });
    if (!hasReason) return;
    if (!reason?.trim()) {
      await confirmDialog({ message: 'Informe um motivo para cancelar.', alertOnly: true });
      return;
    }
    const carrier = order.delivery?.carrier;
    const { confirmed } = await confirmDialog({
      // Nome da transportadora, não a chave interna ("correios_pac").
      message: `Cancelar a entrega despachada via ${carrier ? carrierNameVendor(carrier) : 'transportadora'}?`,
      detail:
        carrier === 'uber_direct'
          ? 'A corrida será cancelada na Uber e o pedido voltará para Separando.'
          : 'O pedido voltará para Separando e o código de rastreio será removido.',
      confirmLabel: 'Cancelar entrega',
      variant: 'danger',
    });
    if (!confirmed) return;

    setCancellingDelivery(true);
    setCancelDeliveryError(null);
    try {
      const { res, data } = await callApi('/api/delivery', {
        method: 'DELETE',
        body: { orderId: order.id, reason: (reason ?? '').trim() },
      });
      if (!res.ok) {
        setCancelDeliveryError(data.error || 'Não foi possível cancelar a entrega.');
        return;
      }
      setTrackingCode('');
    } catch {
      setCancelDeliveryError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setCancellingDelivery(false);
    }
  }

  // Cliente desistiu por engano e avisou a loja: tira o pedido de desistência.
  async function keepOrder() {
    if (!order) return;
    // confirmDialog devolve { confirmed }: antes o teste era no objeto, que
    // é sempre verdadeiro, e tocar em Cancelar mantinha o pedido do mesmo jeito.
    const { confirmed } = await confirmDialog({
      message: 'O cliente quer manter o pedido?',
      detail: 'O aviso sai e o envio volta a ser liberado.',
      confirmLabel: 'Manter o pedido',
    });
    if (!confirmed) return;
    setKeeping(true);
    setKeepError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/desistir`, { method: 'DELETE' });
      if (!res.ok) setKeepError(data.error ?? 'Não foi possível agora.');
    } catch {
      setKeepError('Erro de conexão. Tente novamente.');
    } finally {
      setKeeping(false);
    }
  }

  async function handleCancelOrder() {
    if (!order || order.status === 'cancelled' || order.status === 'delivered') return;
    // Só pedido já pago teve o estoque debitado (pending_payment/payment_expired não).
    // Já com os Correios/Jadlog: o estoque volta quando o pacote voltar.
    const emTransito = order.status === 'shipped' && isManualDispatch(order.delivery?.carrier ?? '');
    const willReturnStock = order.status !== 'pending_payment' && order.status !== 'payment_expired' && !emTransito;
    // Pago pela AbacatePay: confirmar o cancelamento já devolve o dinheiro.
    const pago = !!order.payment.paidAt;
    const estornaAqui = pago && !pagoPorFora(order.payment);
    const total = formatCurrency(order.totalCents);
    const { confirmed, value: reason } = await confirmDialog({
      message: estornaAqui ? `Cancelar e estornar ${total}?` : 'Cancelar este pedido?',
      detail: `${willReturnStock ? 'O estoque será devolvido. ' : ''}${emTransito ? 'O pacote já está com a transportadora: as peças voltam ao estoque quando você marcar que ele chegou de volta. ' : ''}${
        estornaAqui
          ? `Os ${total} voltam para o cliente pela AbacatePay, no mesmo meio do pagamento. `
          : pago
            ? `O cliente pagou ${total} por fora: devolva pelo mesmo meio e marque como devolvido. `
            : ''
      }${pago ? 'O cliente recebe um e-mail avisando. ' : ''}Esta ação não tem como desfazer.`,
      withInput: true,
      inputPlaceholder: 'Motivo, o cliente vai ver (opcional)',
      confirmLabel: estornaAqui ? 'Cancelar e estornar' : 'Cancelar pedido',
      variant: 'danger',
    });
    if (!confirmed) return;
    setCancellingOrder(true);
    setCancelOrderError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/admin-cancel`, {
        method: 'POST',
        body: { reason: (reason ?? '').trim() || 'Cancelado pelo lojista' },
      });
      if (!res.ok) {
        setCancelOrderError(data.error ?? 'Erro ao cancelar pedido');
        return;
      }
      setOrder(prev => (prev ? { ...prev, status: 'cancelled' } : prev));
      if (estornaAqui) await estornar();
      if (data.uberCancelFailed) {
        setCancelOrderError(
          'Pedido cancelado, mas a corrida na Uber não pôde ser cancelada automaticamente. Cancele pelo app da Uber.',
        );
      }
      if (data.prePostagemCancelFailed) {
        setCancelOrderError(
          'Pedido cancelado, mas os Correios não cancelaram a etiqueta agora. Se a coleta passar, não entregue o pacote.',
        );
      }
    } catch {
      setCancelOrderError('Erro de conexão. Tente novamente.');
    } finally {
      setCancellingOrder(false);
    }
  }

  // Pacote de pedido cancelado voltou para a loja: as peças entram no estoque.
  async function reporEstoque() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'O pacote voltou para a loja?',
      detail:
        'Confira se as peças estão todas no pacote e em bom estado. Elas voltam ao estoque e ficam à venda de novo.',
      confirmLabel: 'Devolver ao estoque',
    });
    if (!confirmed) return;
    setRestocking(true);
    setRestockError(null);
    try {
      const { res, data } = await callApi(`/api/painel/pedidos/${order.id}/repor-estoque`, { method: 'POST' });
      if (!res.ok) setRestockError(data.error ?? 'Não foi possível devolver ao estoque agora.');
    } catch {
      setRestockError('Erro de conexão. Tente de novo.');
    } finally {
      setRestocking(false);
    }
  }

  // Estorno pela AbacatePay (valor total). Pagamento por fora não passa por
  // ela: nesse caso o painel só oferece o "Já devolvi por fora".
  async function refundViaAbacate() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: `Estornar ${formatCurrency(order.totalCents)} pela AbacatePay?`,
      detail: 'O valor inteiro volta para o cliente pelo mesmo meio de pagamento. Não tem como desfazer.',
      confirmLabel: 'Estornar agora',
      variant: 'danger',
    });
    if (!confirmed) return;
    await estornar();
  }

  async function estornar() {
    if (!order) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/refund`, { method: 'POST', body: {} });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível estornar.');
    } catch {
      setRefundError('Erro de conexão. Confira na AbacatePay antes de tentar de novo.');
    } finally {
      setRefunding(false);
    }
  }

  // Cobrança paga em dobro: estorna só ela, o pedido segue pago.
  async function refundDuplicate(chargeId: string) {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'Estornar a cobrança em dobro pela AbacatePay?',
      detail:
        'O valor dessa cobrança volta para o cliente pelo mesmo meio de pagamento. O pedido continua pago. Não tem como desfazer.',
      confirmLabel: 'Estornar agora',
      variant: 'danger',
    });
    if (!confirmed) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/refund-duplicate`, {
        method: 'POST',
        body: { chargeId },
      });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível estornar.');
    } catch {
      setRefundError('Erro de conexão. Confira na AbacatePay antes de tentar de novo.');
    } finally {
      setRefunding(false);
    }
  }

  async function markRefunded() {
    if (!order) return;
    const { confirmed, value: note } = await confirmDialog({
      message: 'Marcar o estorno como feito?',
      detail: `Confirme só depois de devolver ${formatCurrency(order.totalCents)} ao cliente. Fica registrado no histórico do pedido.`,
      withInput: true,
      inputPlaceholder: 'Como foi devolvido (opcional)',
      confirmLabel: 'Estorno feito',
    });
    if (!confirmed) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/mark-refunded`, {
        method: 'POST',
        body: { note: (note ?? '').trim() || undefined },
      });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível registrar o estorno.');
    } catch {
      setRefundError('Erro de conexão. Tente novamente.');
    } finally {
      setRefunding(false);
    }
  }

  async function fixTrackingCode() {
    if (!order) return;
    const { confirmed, value } = await confirmDialog({
      message: 'Corrigir código de rastreio',
      detail: `Código atual: ${order.delivery?.trackingCode ?? 'nenhum'}. O cliente vê o novo código na página do pedido; nenhum e-mail novo é enviado.`,
      withInput: true,
      inputPlaceholder: 'Novo código de rastreio',
      confirmLabel: 'Salvar código',
    });
    if (!confirmed || !value?.trim()) return;
    setCancelDeliveryError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/tracking-code`, {
        method: 'POST',
        body: { trackingCode: value.trim() },
      });
      if (!res.ok) setCancelDeliveryError(data.error ?? 'Não foi possível corrigir o código.');
    } catch {
      setCancelDeliveryError('Erro de conexão. Tente novamente.');
    }
  }

  const isAdmin = user?.role === 'admin';
  // Vendedor: só cancelado sem dinheiro envolvido (como sempre foi).
  // Admin: qualquer pedido, pelo servidor, que desfaz estoque, cupom e Uber.
  const canDelete = !!order && (isAdmin || (order.status === 'cancelled' && !hasMoneyHistory(order)));

  async function handleDelete() {
    if (!order || !canDelete) return;
    const active = order.status !== 'cancelled' && order.status !== 'delivered' && order.status !== 'payment_expired';
    const warnings = [
      active && order.status === 'pending_payment' ? 'A reserva do estoque será liberada.' : null,
      active && order.status !== 'pending_payment' ? 'O estoque destes itens volta para a loja.' : null,
      order.status === 'shipped' && order.delivery?.carrier === 'uber_direct'
        ? 'A corrida da Uber será cancelada.'
        : null,
      order.status === 'delivered' ? 'As peças já saíram da loja, então a saída do estoque continua.' : null,
      hasMoneyHistory(order)
        ? `Pedido pago (${formatCurrency(order.totalCents)}): ele some dos relatórios e do controle de estorno. Se precisar devolver, faça por fora.`
        : null,
      'Some todo o rastro do pedido (histórico do estoque, uso do cupom, notificações e trocas). O cliente não recebe e-mail. Esta ação não tem como desfazer.',
    ]
      .filter(Boolean)
      .join(' ');
    const { confirmed } = await confirmDialog({
      message: 'Apagar permanentemente este pedido?',
      detail: warnings,
      confirmLabel: 'Apagar pedido',
      variant: 'danger',
    });
    if (!confirmed) return;
    setDeleting(true);
    try {
      if (isAdmin) {
        const { res, data } = await callApi(`/api/orders/${order.id}/admin-delete`, { method: 'POST' });
        if (!res.ok) throw new Error(data.error || 'Não foi possível apagar o pedido. Tente de novo.');
        if (data.uberCancelFailed) {
          await confirmDialog({
            message: 'Pedido apagado, mas a corrida da Uber não pôde ser cancelada. Cancele pelo app da Uber.',
            alertOnly: true,
          });
        }
      } else {
        await deleteDoc(doc(db, 'orders', id));
        deleteDoc(doc(db, 'orders', id, CUSTOS_COLLECTION, CUSTOS_DOC)).catch(() => {});
        // Refaz o caixa de frete sem o pedido apagado (o servidor relê os pedidos).
        callApi('/api/painel/shipping-ledger', { method: 'POST' }).catch(() => {});
      }
      router.push('/painel/pedidos');
    } catch (err) {
      setDeleting(false);
      await confirmDialog({
        message: err instanceof Error && isAdmin ? err.message : 'Não foi possível apagar o pedido. Tente de novo.',
        alertOnly: true,
      });
    }
  }

  if (loading) return <PedidoSkeleton />;

  if (!order && loadError) {
    return <PanelErrorState message="Não foi possível carregar o pedido." onRetry={() => window.location.reload()} />;
  }
  if (!order) {
    return (
      <div className="panel-card panel-empty mx-auto max-w-5xl">
        <span className="panel-empty-icon">
          <IconBox size={20} />
        </span>
        <p className="text-[15px] font-medium text-ink sm:text-[13px]">Pedido não encontrado</p>
        <p className="mt-1 max-w-[40ch] text-[13px] text-faint sm:text-[12px]">
          Ele pode ter sido apagado, ou o link está incompleto.
        </p>
        <Link
          href="/painel/pedidos"
          className="btn-outline mt-4 inline-flex min-h-11 items-center px-5 text-[15px] sm:text-[12px]"
        >
          Ver todos os pedidos
        </Link>
      </div>
    );
  }

  const timeline = [...(order.timeline ?? [])].reverse();
  // Só dígitos, sem o 55 (o cadastro guarda o celular com DDD).
  const customerPhone =
    ((customer as (User & { phone?: string }) | null)?.phone ?? '')
      .replace(/\D/g, '')
      .replace(/^55(?=\d{10,11}$)/, '') || null;
  const subtotal = order.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const nomeCliente = (customer?.name || (order as Order & { customerName?: string }).customerName || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');
  const pecas = order.items.reduce((s, i) => s + i.quantity, 0);
  const carrierPedido =
    order.delivery?.carrier ??
    (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;
  const envioCurto = !carrierPedido
    ? '-'
    : carrierPedido === 'pickup'
      ? 'Retirada'
      : carrierPedido === 'uber_direct'
        ? 'Motoboy'
        : carrierPedido.startsWith('correios_sedex')
          ? 'SEDEX'
          : carrierPedido.startsWith('correios_pac')
            ? 'PAC'
            : carrierPedido.startsWith('jadlog')
              ? 'Jadlog'
              : carrierNameVendor(carrierPedido);
  const isPickupOrder =
    (order.delivery?.carrier ??
      (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier) === 'pickup';

  // Pagamento: mesmo card, renderizado antes do Cliente quando o pedido
  // ainda espera pagamento (é o que a vendedora precisa ver primeiro).
  const paymentCard = (
    <Card title="Pagamento" icon="card">
      {order.payment.abacateSandbox && (
        <div className="border -mt-1 mb-2.5 flex items-center gap-1.5 rounded-md border-amber-200 bg-amber-50 px-2.5 py-1.5">
          <span className="text-[15px] font-bold text-amber-700 sm:text-[13px]">Pagamento de teste</span>
          <span className="text-[13px] text-amber-600 sm:text-[12px]">· AbacatePay Dev Mode, nenhum valor real</span>
        </div>
      )}
      {/* Status do PAGAMENTO, não do pedido: "A caminho" aqui confundia. */}
      <Row
        label="Situação"
        value={
          order.payment.paidAt
            ? 'Pago'
            : order.payment.lateCaptureTxId
              ? 'Recebido depois do cancelamento'
              : order.status === 'payment_expired'
                ? 'PIX expirado'
                : order.status === 'cancelled'
                  ? 'Não pago'
                  : 'Aguardando pagamento'
        }
      />
      <Row
        label="Como pagou"
        value={
          order.payment.method === 'card'
            ? (order.payment.installments ?? 1) > 1
              ? `Cartão em ${order.payment.installments}x`
              : 'Cartão à vista'
            : 'PIX'
        }
      />
      <Row label="Quando" value={order.payment.paidAt ? quando(order.payment.paidAt) : null} />
      {/* Mesma conta da página do pedido do cliente: produtos + frete - descontos = total. */}
      <div className="border-b border-warm py-2.5">
        {(() => {
          const o = order as typeof order & {
            productsCents?: number;
            shippingCents?: number;
            pixDiscountCents?: number;
            couponDiscountCents?: number;
          };
          const products = o.productsCents ?? subtotal;
          const discount = order.discountCents ?? 0;
          const shipping = o.shippingCents ?? Math.max(0, order.totalCents - products + discount);
          const pix = o.pixDiscountCents ?? 0;
          const coupon = o.couponDiscountCents ?? discount - pix;
          return (
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[15px] text-mid sm:text-[13px]">
                <span>Peças</span>
                <span className="tabular-nums">{formatCurrency(products)}</span>
              </div>
              <div className="flex justify-between text-[15px] text-mid sm:text-[13px]">
                <span>Frete</span>
                <span className="tabular-nums">{shipping === 0 ? 'Grátis' : formatCurrency(shipping)}</span>
              </div>
              {pix > 0 && (
                <div className="flex justify-between text-[15px] text-emerald-700 sm:text-[13px]">
                  <span>Desconto no PIX</span>
                  <span className="tabular-nums">- {formatCurrency(pix)}</span>
                </div>
              )}
              {coupon > 0 && (
                <div className="flex justify-between text-[15px] text-emerald-700 sm:text-[13px]">
                  <span>Cupom{order.couponCode ? ` ${order.couponCode}` : ''}</span>
                  <span className="tabular-nums">- {formatCurrency(coupon)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between">
                <span className="text-[15px] font-bold text-ink sm:text-[14px]">
                  {order.payment.paidAt ? 'Total pago' : 'Total'}
                </span>
                <span className="tabular-nums text-[16px] font-bold text-ink">{formatCurrency(order.totalCents)}</span>
              </div>
            </div>
          );
        })()}
      </div>
      {order.payment.method === 'pix' && order.payment.pixCopyPaste && order.status === 'pending_payment' && (
        <div className="border-b border-warm py-2.5">
          <button
            onClick={() => copy(order.payment.method === 'pix' ? order.payment.pixCopyPaste! : '', 'pix')}
            className="border border-mist min-h-11 w-full rounded-xl text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            {copied === 'pix' ? 'Código PIX copiado!' : 'Copiar código PIX para mandar ao cliente'}
          </button>
        </div>
      )}
      {order.payment.method === 'pix' && order.payment.abacateSandbox && order.status === 'pending_payment' && (
        <div className="pt-3">
          <button
            onClick={simulatePayment}
            disabled={simulatingPayment}
            className="w-full rounded-xl bg-amber-600 py-2.5 text-[15px] font-bold text-white transition-colors hover:bg-amber-700 disabled:opacity-50 sm:text-[13px]"
          >
            {simulatingPayment ? 'Simulando…' : 'Simular pagamento (teste)'}
          </button>
          {simulatePaymentError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {simulatePaymentError}
            </p>
          )}
        </div>
      )}

      {(order.status === 'pending_payment' || order.status === 'payment_expired') && !order.payment.abacateSandbox && (
        <div className="mt-1 border-t border-warm pt-3">
          <p className="mb-2 text-[15px] leading-relaxed text-faint sm:text-[13px]">
            Cliente pagou por fora (dinheiro, transferência, outra plataforma)? Confirme manualmente, sem esperar o
            PIX/cartão.
          </p>
          <button
            onClick={markPaidManually}
            disabled={markingPaid}
            className="w-full rounded-xl bg-ink py-2.5 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[13px]"
          >
            {markingPaid ? 'Confirmando…' : 'Marcar como pago manualmente'}
          </button>
          {markPaidError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {markPaidError}
            </p>
          )}
        </div>
      )}

      {pagoPorFora(order.payment) && (
        <div className="border border-mist mt-2.5 rounded-md bg-warm px-2.5 py-1.5">
          <p className="text-[15px] text-mid sm:text-[12px]">
            <span className="font-semibold">Confirmado manualmente</span>
            {order.payment.confirmedManuallyNote ? ` · ${order.payment.confirmedManuallyNote}` : ''}
          </p>
        </div>
      )}
    </Card>
  );

  return (
    <div className="mx-auto max-w-5xl">
      <CopyStatus message={copyMessage} />
      {/* Cabeçalho: de quem é, quanto, como vai e em que passo está. */}
      <div className="mb-5 flex items-start gap-2">
        {/* Aberto pelo aviso do celular (aba nova, sem histórico), voltar
            saía do painel: aí vai para a lista. */}
        <button
          onClick={() => {
            if (window.history.length > 1) router.back();
            else router.push('/painel/pedidos');
          }}
          aria-label="Voltar para os pedidos"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-faint transition-[background-color,color,transform] duration-150 hover:bg-paper hover:text-ink active:scale-90"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M19 12H5M12 5l-7 7 7 7" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[22px] leading-tight font-normal text-ink">
              {nomeCliente ? `Pedido de ${nomeCliente}` : `Pedido #${order.id.slice(-8).toUpperCase()}`}
            </h1>
            <span className={`${STATUS_BADGE[order.status] ?? 'badge'}`}>{STATUS_LABELS[order.status]}</span>
          </div>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
            {nomeCliente && <span className="font-mono">#{order.id.slice(-8).toUpperCase()} · </span>}
            Feito {quando(order.createdAt)}
          </p>
        </div>
      </div>

      <div className="bg-paper border border-mist mb-4 rounded-2xl px-5 py-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-[13px] text-faint sm:text-[12px]">Peças</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{pecas}</p>
          </div>
          <div>
            <p className="text-[13px] text-faint sm:text-[12px]">{order.payment.paidAt ? 'Pago' : 'Total'}</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{formatCurrency(order.totalCents)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[13px] text-faint sm:text-[12px]">Envio</p>
            <p className="truncate text-[15px] font-semibold text-ink">{envioCurto}</p>
          </div>
        </div>
        {PASSOS.some(p => p.status === order.status) && (
          <div className="border-mist mt-4 border-t pt-4">
            <Passos status={order.status} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {/* ── Todo dinheiro que voltou ao cliente (cancelamento, devolução, troca) ── */}
        <DinheiroDevolvido order={order as unknown as Parameters<typeof DinheiroDevolvido>[0]['order']} />
        <NotasDevolucao orderId={order.id} />

        {/* ── Peça nova de troca: só envia depois de conferir as peças antigas ── */}
        {(() => {
          const troca = (order as { troca?: { origemOrderId: string; aguardandoPecas?: boolean } }).troca;
          if (!troca) return null;
          return (
            <div
              className={`rounded-2xl px-5 py-4 ${troca.aguardandoPecas ? 'border-2 border-amber-300 bg-amber-50' : 'border border-mist bg-warm'}`}
            >
              <p className="text-[15px] font-semibold text-ink sm:text-[13px]">Peça nova de troca</p>
              <p className="mt-0.5 text-[15px] text-mid sm:text-[12.5px]">
                Troca do{' '}
                <Link
                  href={`/painel/pedidos/${troca.origemOrderId}`}
                  className="text-clay underline underline-offset-2"
                >
                  pedido #{troca.origemOrderId.slice(-8).toUpperCase()}
                </Link>
                .{' '}
                {troca.aguardandoPecas
                  ? 'Não envie ainda: espere as peças antigas chegarem e conclua a troca em Trocas.'
                  : 'Peças antigas conferidas: pode enviar.'}
              </p>
            </div>
          );
        })()}

        {/* ── Cliente desistiu da compra pelo site (CDC, art. 49) ── */}
        {order.cancelRequest && order.status !== 'cancelled' && (
          <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
              O cliente pediu para desistir da compra
            </p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              Pedido feito pelo site em {formatDateTime(order.cancelRequest.at)}. É direito dele: cancele e devolva todo
              o valor, frete incluso.
              {order.status === 'shipped'
                ? ' O pedido já saiu: o cliente pode recusar a entrega, e as peças voltam ao estoque quando o pacote chegar.'
                : ' Não envie.'}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                onClick={handleCancelOrder}
                disabled={cancellingOrder}
                className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
              >
                {cancellingOrder
                  ? 'Cancelando…'
                  : order.payment.paidAt && !pagoPorFora(order.payment)
                    ? 'Cancelar e estornar'
                    : 'Cancelar pedido'}
              </button>
              <button
                onClick={keepOrder}
                disabled={cancellingOrder || keeping}
                className="border bg-white w-full rounded-full border-red-300 px-5 py-2.5 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:w-auto sm:text-[13px]"
              >
                {keeping ? 'Liberando…' : 'Cliente quer manter o pedido'}
              </button>
            </div>
            {keepError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {keepError}
              </p>
            )}
          </div>
        )}

        {/* ── Detector de golpe (ver src/lib/orders/risk.ts) ── */}
        {/* O alerta de risco serve para decidir se despacha: depois do envio só ocupa espaço. */}
        {order.status !== 'shipped' && order.status !== 'delivered' && <RiskCard order={order} user={user} />}

        {/* ── Contestação (chargeback/MED) aberta pelo cliente ── */}
        {order.payment.dispute && (
          <div
            role={order.payment.dispute.state === 'open' ? 'alert' : undefined}
            className={`rounded-2xl px-5 py-4 ${order.payment.dispute.state === 'open' ? 'border-2 border-red-400 bg-red-50' : 'border border-mist bg-warm'}`}
          >
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
              {order.payment.dispute.state === 'open'
                ? order.payment.dispute.chargeId
                  ? 'Cobrança em dobro contestada pelo cliente'
                  : 'Pagamento contestado pelo cliente'
                : order.payment.dispute.state === 'lost'
                  ? 'Contestação perdida: o valor voltou para o cliente'
                  : 'Contestação encerrada a favor da loja'}
            </p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              {order.payment.dispute.state === 'open'
                ? order.payment.dispute.chargeId
                  ? `O cliente contestou a cobrança paga a mais (id ${order.payment.dispute.chargeId.slice(-8)}), não a do pedido. O pedido pode ser enviado. Responda pelo painel da AbacatePay mostrando que a cobrança em dobro foi devolvida.`
                  : 'Não envie o pedido até resolver. Responda à contestação pelo painel da AbacatePay, com nota e comprovantes.'
                : `Atualizado em ${formatDateTime(order.payment.dispute.at)}.`}
              {order.payment.dispute.reason && order.payment.dispute.reason !== 'Dispute created'
                ? ` Motivo: ${order.payment.dispute.reason}`
                : ''}
            </p>
          </div>
        )}

        {/* ── Cliente pagou o mesmo pedido duas vezes ── */}
        {(() => {
          const refunded = order.payment.duplicateRefundedTxIds ?? [];
          const pending = (order.payment.duplicateTxIds ?? []).filter(id => !refunded.includes(id));
          if (!pending.length) return null;
          return (
            <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
              <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
                {pending.length > 1
                  ? `O cliente pagou este pedido ${pending.length + 1} vezes`
                  : 'O cliente pagou este pedido duas vezes'}
              </p>
              <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
                O pedido já estava pago quando chegou outro pagamento. Estorne a cobrança a mais: o pedido continua pago
                e o cliente recebe de volta só o que pagou em dobro.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {pending.map(id => (
                  <button
                    key={id}
                    onClick={() => refundDuplicate(id)}
                    disabled={refunding}
                    className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
                  >
                    {refunding ? 'Estornando…' : `Estornar cobrança em dobro (${id.slice(-8)})`}
                  </button>
                ))}
              </div>
              {refundError && (
                <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                  {refundError}
                </p>
              )}
            </div>
          );
        })()}

        {/* ── Pagamento recebido com o pedido já cancelado/expirado ── */}
        {order.payment.lateCaptureTxId && !order.payment.paidAt && order.payment.refundStatus !== 'done' && (
          <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
              Pagamento recebido depois do {order.status === 'payment_expired' ? 'vencimento' : 'cancelamento'}
            </p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              O cliente pagou {formatCurrency(order.totalCents)}
              {order.payment.lateCaptureAt ? ` em ${formatDateTime(order.payment.lateCaptureAt)}` : ''}, mas o pedido já
              estava {order.status === 'payment_expired' ? 'com o PIX vencido' : 'cancelado'}.
              {order.status === 'payment_expired'
                ? ' Se ainda tiver os itens, marque como pago logo abaixo, em Pagamento. Se não, devolva o valor ao cliente.'
                : ' Devolva o valor ao cliente pelo mesmo meio de pagamento.'}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                onClick={refundViaAbacate}
                disabled={refunding || order.payment.refundStatus === 'processing'}
                className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
              >
                {refunding
                  ? 'Estornando…'
                  : order.payment.refundStatus === 'processing'
                    ? 'Estorno em andamento…'
                    : `Estornar ${formatCurrency(order.totalCents)} pela AbacatePay`}
              </button>
              <button
                onClick={markRefunded}
                disabled={refunding}
                className="border bg-white w-full rounded-full border-red-300 px-5 py-2.5 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:w-auto sm:text-[13px]"
              >
                Já devolvi por fora
              </button>
            </div>
            {refundError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {refundError}
              </p>
            )}
          </div>
        )}

        {/* ── Cancelado com o pacote na transportadora: estoque espera a volta ── */}
        {order.status === 'cancelled' && order.restockPending && (
          <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">As peças ainda não voltaram ao estoque</p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              O pedido foi cancelado com o pacote já com a transportadora. Quando ele chegar de volta na loja, confira
              as peças e devolva ao estoque.
            </p>
            <button
              onClick={reporEstoque}
              disabled={restocking}
              className="mt-3 w-full rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              {restocking ? 'Devolvendo…' : 'Pacote voltou: devolver ao estoque'}
            </button>
            {restockError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {restockError}
              </p>
            )}
          </div>
        )}

        {/* ── Pedido pago e cancelado: estorno pendente ── */}
        {order.status === 'cancelled' &&
          order.payment.paidAt &&
          (order.payment.refundStatus === 'done' ? (
            <div className="border border-mist rounded-2xl bg-warm px-5 py-3.5 text-[15px] text-mid sm:text-[13px]">
              <span className="font-semibold text-ink">{formatCurrency(order.totalCents)} devolvidos ao cliente</span>
              {order.payment.refundedAt ? ` em ${formatDateTime(order.payment.refundedAt)}` : ''}.
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4">
              <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
                Devolva {formatCurrency(order.totalCents)} ao cliente
              </p>
              <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
                {pagoPorFora(order.payment)
                  ? 'Este pedido foi pago por fora da AbacatePay e depois cancelado. Devolva pelo mesmo meio e marque aqui quando terminar.'
                  : `Este pedido foi pago (${order.payment.method === 'pix' ? 'PIX' : 'cartão'}) e depois cancelado. O estorno pela AbacatePay devolve o valor inteiro pelo mesmo meio de pagamento.`}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                {!pagoPorFora(order.payment) && (
                  <button
                    onClick={refundViaAbacate}
                    disabled={refunding || order.payment.refundStatus === 'processing'}
                    className="w-full rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[13px]"
                  >
                    {refunding
                      ? 'Estornando…'
                      : order.payment.refundStatus === 'processing'
                        ? 'Estorno em andamento…'
                        : `Estornar ${formatCurrency(order.totalCents)} pela AbacatePay`}
                  </button>
                )}
                <button
                  onClick={markRefunded}
                  disabled={refunding}
                  className={`w-full rounded-full px-5 py-2.5 text-[15px] font-semibold transition-colors disabled:opacity-50 sm:w-auto sm:text-[13px] ${pagoPorFora(order.payment) ? 'bg-ink text-paper hover:bg-ink/80' : 'border bg-paper border-mist-d text-ink hover:bg-warm'}`}
                >
                  {pagoPorFora(order.payment) ? 'Marcar estorno como feito' : 'Já devolvi por fora'}
                </button>
              </div>
              {refundError && (
                <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                  {refundError}
                </p>
              )}
            </div>
          ))}

        {/* ── Alerta de ação necessária ── */}
        {order.status === 'paid' && (
          <div className="animate-fade-in rounded-xl border-2 border-clay-l bg-clay-l/5 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink">Próximo passo: separar as peças</p>
            <p className="mb-3 text-[15px] text-mid sm:text-[14px]">
              O pagamento caiu. Pegue as peças da lista &quot;O que separar&quot; e toque no botão quando começar.
            </p>
            <button
              onClick={advanceStatus}
              disabled={updating}
              aria-busy={updating || undefined}
              className="min-h-12 w-full rounded-xl bg-clay py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-clay-d active:scale-[0.98] disabled:opacity-50"
            >
              {updating ? 'Salvando…' : 'Comecei a separar o pedido'}
            </button>
          </div>
        )}

        {order.status === 'preparing' &&
          (() => {
            const shipping = (
              order as unknown as {
                selectedShipping?: { carrier?: string; label?: string; priceCents?: number; estimatedDays?: number };
              }
            ).selectedShipping;
            const carrier = shipping?.carrier ?? 'correios_pac';
            const isPickup = carrier === 'pickup';
            const isUberDirect = carrier === 'uber_direct';
            // Correios e Jadlog despacham manual: posta na agência e informa o
            // código de rastreio (sem compra de etiqueta automática).
            const isManualCarrier = isManualDispatch(carrier);
            const isCorreiosCarrier = isCorreios(carrier);
            const codeOk = isValidTrackingCodeFor(carrier, trackingCode);
            const CARRIER_LABELS: Record<string, string> = {
              correios_pac: 'Correios PAC',
              correios_sedex: 'Correios SEDEX',
              jadlog_package: 'Jadlog Package',
              jadlog_expresso: 'Jadlog Expresso',
              pickup: 'Retirada na loja',
              uber_direct: 'Uber Direct',
            };
            return (
              <div className="border flex animate-fade-in flex-col gap-3 rounded-xl border-ink/20 bg-ink/5 px-5 py-4">
                <p className="text-[15px] font-bold text-ink">Pedido sendo separado</p>

                {/* Forma de envio escolhida pelo cliente, não editável */}
                <div className="bg-white border border-mist flex items-center justify-between rounded-xl px-4 py-3 dark:bg-warm">
                  <div>
                    <p className="mb-0.5 text-[15px] text-mid sm:text-[13px]">Envio escolhido pelo cliente</p>
                    <p className="text-[15px] font-semibold text-ink">
                      {CARRIER_LABELS[carrier] ?? shipping?.label ?? carrier}
                    </p>
                    {shipping?.estimatedDays !== undefined && !isPickup && (
                      <p className="mt-0.5 text-[15px] text-mid sm:text-[13px]">
                        Prazo:{' '}
                        {shipping.estimatedDays === 0
                          ? 'hoje'
                          : plural(shipping.estimatedDays, 'dia útil', 'dias úteis')}
                      </p>
                    )}
                  </div>
                  {shipping?.priceCents !== undefined && (
                    <span className="text-[15px] font-bold text-ink sm:text-[14px]">
                      {shipping.priceCents === 0 ? 'Grátis' : formatCurrency(shipping.priceCents)}
                    </span>
                  )}
                </div>

                {isPickup ? (
                  <p className="text-[15px] text-mid sm:text-[14px]">
                    O cliente vai buscar na loja. Quando ele levar o pedido, toque em &quot;Cliente retirou&quot;: o
                    pedido fica como entregue e o cliente recebe o e-mail.
                  </p>
                ) : isUberDirect ? (
                  <p className="text-[15px] text-mid sm:text-[14px]">
                    Embalou? Toque em &quot;Chamar motoboy&quot; e a Uber manda alguém buscar o pacote. Você acompanha o
                    caminho dele aqui.
                  </p>
                ) : isCorreiosCarrier ? (
                  <>
                    <CorreiosLabelCard
                      orderId={order.id}
                      user={user!}
                      onCode={setTrackingFromLabel}
                      prePostagem={(order.delivery as { prePostagem?: PrePostagemView } | undefined)?.prePostagem}
                    />
                    <p className="text-[15px] text-mid sm:text-[13px]">
                      Cole a etiqueta no pacote. Quando os Correios pegarem o pacote, o pedido passa para Enviado
                      sozinho e o cliente recebe o e-mail com o rastreio. Se quiser adiantar, confirme abaixo.
                    </p>
                  </>
                ) : isManualCarrier ? (
                  <p className="text-[15px] text-mid sm:text-[14px]">
                    Poste numa unidade da Jadlog e cole aqui o código de rastreio do comprovante pra confirmar o
                    despacho.
                  </p>
                ) : (
                  <p className="text-[15px] text-mid sm:text-[14px]">
                    Forma de envio sem despacho automático. Combine a entrega com o cliente e informe o código de
                    rastreio, se houver.
                  </p>
                )}

                {dispatchError && (
                  <p
                    role="alert"
                    className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
                  >
                    {dispatchError}
                  </p>
                )}

                {!isPickup && !isUberDirect ? (
                  <>
                    {/* Sem autocorreção nem maiúscula automática: o corretor do
                      celular "consertava" AA123456789BR. Colar lê a área de
                      transferência direto (o app dos Correios copia o código). */}
                    <div className="relative">
                      <input
                        type="text"
                        value={trackingCode}
                        // Maiúscula sem o cursor pular para o fim ao corrigir uma letra no meio.
                        onChange={e =>
                          setTrackingCode(
                            formatKeepingCaret(
                              e.currentTarget,
                              v => v.toUpperCase().replace(/\s+/g, ''),
                              ch => !/\s/.test(ch),
                            ),
                          )
                        }
                        // Enter confirma o despacho quando o código já está certo
                        // (o teclado do celular mostra "Concluir").
                        enterKeyHint="done"
                        onKeyDown={e => {
                          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          if (codeOk && !updating) advanceStatus();
                        }}
                        placeholder={isCorreiosCarrier ? 'AA123456789BR' : 'Código de rastreio'}
                        aria-label="Código de rastreio"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={30}
                        className="border border-mist bg-white w-full rounded-xl py-3.5 pr-[6rem] pl-4 font-mono text-[15px] tracking-wide focus:border-ink focus:outline-none dark:bg-warm"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const text = await navigator.clipboard.readText();
                            if (text.trim()) {
                              setTrackingCode(text.toUpperCase().replace(/\s+/g, '').slice(0, 30));
                              setPasteFailed(false);
                              setPasted(true);
                              if (pastedTimer.current) clearTimeout(pastedTimer.current);
                              pastedTimer.current = setTimeout(() => setPasted(false), 1500);
                            }
                          } catch {
                            setPasteFailed(true);
                          }
                        }}
                        className={`absolute top-1/2 right-1.5 h-10 -translate-y-1/2 rounded-full px-4 text-[15px] font-semibold transition-colors sm:text-[14px] ${pasted ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-warm text-ink hover:bg-mist'}`}
                      >
                        <SwapText show={pasted ? 'Colado' : 'Colar'} options={['Colar', 'Colado']} />
                      </button>
                    </div>
                    {pasteFailed && (
                      <p className="text-[15px] text-mid sm:text-[13px]">
                        Não deu para ler a área de transferência. Toque e segure no campo para colar.
                      </p>
                    )}
                    {trackingCode.trim().length > 0 && !codeOk && (
                      <p className="text-[15px] text-amber-700 sm:text-[13px] dark:text-amber-300">
                        {isCorreiosCarrier
                          ? 'Isso não parece um código dos Correios (formato esperado: AA123456789BR). Confere antes de continuar.'
                          : 'Código muito curto ou longo. Confere antes de continuar.'}
                      </p>
                    )}
                    <button
                      onClick={advanceStatus}
                      disabled={updating || !codeOk}
                      aria-busy={updating || undefined}
                      className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50"
                    >
                      {updating ? 'Salvando…' : 'Confirmar despacho'}
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => dispatchDelivery()}
                    disabled={updating}
                    aria-busy={updating || undefined}
                    className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-50"
                  >
                    {updating
                      ? isPickup
                        ? 'Salvando…'
                        : 'Chamando motoboy…'
                      : isPickup
                        ? 'Cliente retirou'
                        : 'Chamar motoboy'}
                  </button>
                )}
              </div>
            );
          })()}

        {/* Entrega Uber concluída: foto e assinatura guardadas; reembolsos da Uber. */}
        {order.delivery?.carrier === 'uber_direct' &&
          (!!order.delivery.proof || !!order.delivery.uberRefunds?.length) && (
            <div className="flex flex-col gap-3">
              {order.status === 'delivered' && (
                <UberDeliveryProof orderId={order.id} delivery={order.delivery} audience="loja" />
              )}
              <UberRefunds delivery={order.delivery} />
            </div>
          )}

        {/* Uber: volta do pacote, custo final e pedido de reembolso. Ficam
            depois da volta também, quando a corrida já saiu do pedido. */}
        {(order.delivery?.carrier === 'uber_direct' ||
          !!order.delivery?.uberReturn ||
          !!order.delivery?.uberRefundRequests?.length ||
          !!order.delivery?.uberCanceledRides?.length) && (
          <div className="flex flex-col gap-3 empty:hidden">
            <UberReturnCard delivery={order.delivery} />
            <UberCostCard delivery={order.delivery} />
            {(order.status === 'delivered' ||
              !!order.delivery.uberReturn ||
              !!order.delivery.uberRefundRequests?.length ||
              !!order.delivery.uberCanceledRides?.length) && (
              <UberRefundRequest
                orderId={order.id}
                delivery={order.delivery}
                items={order.items}
                totalCents={order.totalCents}
                user={user}
              />
            )}
          </div>
        )}

        {order.status === 'shipped' && (
          <div className="border border-mist flex animate-fade-in flex-col gap-3 rounded-xl px-5 py-4">
            <div>
              <p className="flex items-center gap-1.5 text-[15px] font-bold text-ink">
                <IconTruck size={15} className="text-clay" /> Pedido a caminho
              </p>
              <p className="mt-1 text-[15px] leading-relaxed text-mid sm:text-[13px]">
                {order.delivery?.carrier && isCorreios(order.delivery.carrier)
                  ? 'Agora é com os Correios. Quando entregarem, o pedido fica como Entregue sozinho.'
                  : order.delivery?.carrier === 'uber_direct'
                    ? 'O motoboy está levando. Acompanhe abaixo.'
                    : 'Quando o cliente receber, toque em Confirmar entrega.'}
              </p>
            </div>

            {/* ── Uber Direct: entregador em tempo real ─────────────────── */}
            {order.delivery?.carrier === 'uber_direct' && (
              <UberTracking
                delivery={order.delivery}
                audience="loja"
                addressLabel={(() => {
                  const a = toAddress(order.address);
                  return a ? streetLine(a) || undefined : undefined;
                })()}
              />
            )}

            {/* Código de rastreio (Correios / Jadlog) */}
            {order.delivery?.trackingCode && (
              <div className="flex items-center justify-between rounded-xl bg-warm px-3 py-2.5">
                <div>
                  <p className="mb-0.5 text-[15px] text-mid sm:text-[13px]">Código de rastreio</p>
                  <p className="font-mono text-[15px] font-bold text-ink">{order.delivery.trackingCode}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={fixTrackingCode}
                    className="min-h-11 rounded-lg px-2.5 text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:text-[14px]"
                  >
                    Corrigir
                  </button>
                  <button
                    onClick={() => copy(order.delivery!.trackingCode!, 'tracking')}
                    className="min-h-11 rounded-lg px-2.5 text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[14px]"
                  >
                    <SwapText show={copied === 'tracking' ? 'Copiado!' : 'Copiar'} options={['Copiar', 'Copiado!']} />
                  </button>
                </div>
              </div>
            )}
            {order.delivery?.trackingUrl && order.delivery?.carrier !== 'uber_direct' && (
              <a
                href={order.delivery.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-[15px] font-semibold text-clay hover:underline sm:text-[14px]"
              >
                Ver onde o pacote está
              </a>
            )}
            {order.delivery?.labelUrl && (
              <a
                href={order.delivery.labelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-mist flex min-h-12 w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[15px] font-semibold text-mid transition-colors hover:bg-warm sm:text-[14px]"
              >
                Reimprimir etiqueta
              </a>
            )}
            {/* Correios fecha sozinho pelo rastreio: o botão fica de reserva, sem chamar atenção. */}
            <button
              onClick={advanceStatus}
              disabled={updating}
              aria-busy={updating || undefined}
              className={`min-h-12 w-full rounded-xl py-3 text-[15px] font-bold transition-[background-color,transform] duration-150 active:scale-[0.98] disabled:opacity-50 ${
                order.delivery?.carrier && isCorreios(order.delivery.carrier)
                  ? 'border border-mist bg-paper text-ink hover:bg-warm'
                  : 'bg-ink text-paper hover:bg-ink/80'
              }`}
            >
              {updating
                ? 'Salvando…'
                : order.delivery?.carrier && isCorreios(order.delivery.carrier)
                  ? 'Já foi entregue? Confirmar entrega'
                  : 'Confirmar entrega ao cliente'}
            </button>

            {/* Ação que desfaz o envio: longe do botão principal (antes um
                texto vermelho miúdo logo embaixo dele, fácil de tocar sem querer). */}
            <div className="border-mist mt-3 flex flex-col gap-2 border-t pt-4">
              {cancelDeliveryError && (
                <p
                  role="alert"
                  className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[13px]"
                >
                  {cancelDeliveryError}
                </p>
              )}
              <p className="text-[15px] text-mid sm:text-[13px]">
                Deu algum problema com o envio? Cancele a entrega e o pedido volta para Separando.
              </p>
              <button
                onClick={cancelDelivery}
                disabled={cancellingDelivery}
                className="border min-h-11 w-full rounded-xl border-red-200 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 sm:text-[14px] dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
              >
                {cancellingDelivery ? 'Cancelando…' : 'Cancelar entrega'}
              </button>
            </div>
          </div>
        )}

        {order.status === 'pending_payment' && (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-4 dark:border-amber-500/40 dark:bg-amber-500/10">
            <p className="mb-1 text-[15px] font-bold text-ink">Esperando o cliente pagar</p>
            <p className="text-[15px] leading-relaxed text-mid sm:text-[13px]">
              Não separe ainda. Quando o pagamento cair, o pedido vai sozinho para a aba Para enviar e você recebe o
              aviso.
              {order.payment.method === 'pix' ? ' O PIX vence se o cliente não pagar a tempo.' : ''}
            </p>
          </div>
        )}
        {order.status === 'pending_payment' && paymentCard}

        {/* ── Itens: o que pegar na prateleira, com foto grande e a quantidade em destaque ── */}
        <Card
          title={order.status === 'paid' || order.status === 'preparing' ? 'O que separar' : 'Peças do pedido'}
          icon="box"
          hint={plural(pecas, 'peça', 'peças')}
        >
          <ul className="divide-y divide-mist">
            {order.items.map((item, i) => {
              const detalhes = [
                SIZE_LABEL[item.variant.size] ?? item.variant.size,
                item.variant.colorName || item.variant.color,
                item.variant.fabric,
              ].filter(Boolean);
              return (
                <li key={i} className="flex items-center gap-3.5 py-3">
                  <div className="border border-mist relative h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-warm">
                    {item.image && <Thumb src={item.image} alt={item.productName} sizes="64px" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[14px]">{item.productName}</p>
                    {detalhes.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {detalhes.map(d => (
                          <span
                            key={d}
                            className="rounded-full bg-warm px-2.5 py-0.5 text-[15px] font-medium text-ink sm:text-[12px]"
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="mt-1.5 text-[13px] text-faint sm:text-[12px]">
                      {formatCurrency(item.unitPrice)} cada · <span className="font-mono">{item.sku}</span>
                    </p>
                    {(item.note || item.swapSku) && <FronhaTrocada item={item} />}
                  </div>
                  <span
                    aria-label={`${item.quantity} ${item.quantity === 1 ? 'unidade' : 'unidades'}`}
                    className={`tabular-nums flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl px-2 text-[16px] font-bold ${item.quantity > 1 ? 'bg-clay text-paper' : 'bg-warm text-ink'}`}
                  >
                    {item.quantity}x
                  </span>
                </li>
              );
            })}
          </ul>
          {(order.status === 'paid' || order.status === 'preparing') && (
            <Link
              href={`/painel/pedidos/${order.id}/etiqueta`}
              className="border border-mist mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
            >
              <IconPrint size={14} /> Imprimir lista para separar
            </Link>
          )}
        </Card>

        <PecasDoPacote order={order} />

        {/* ── Para quem vai: cliente e endereço juntos, como na etiqueta do pacote ── */}
        <Card title={isPickupOrder ? 'Quem vai buscar' : 'Para quem vai'} icon="user">
          <div className="py-2">
            <p className="text-[16px] font-semibold text-ink">
              {customer?.name || (order as Order & { customerName?: string }).customerName || 'Cliente'}
            </p>
            {isPickupOrder ? (
              <p className="mt-1 text-[15px] text-mid sm:text-[13px]">Vai buscar o pedido na loja.</p>
            ) : (
              <address className="mt-1 text-[15px] leading-relaxed text-ink not-italic sm:text-[14px]">
                {order.address.street}, {order.address.number}
                {order.address.complement ? ` (${order.address.complement})` : ''}
                <br />
                {order.address.neighborhood}, {order.address.city} / {order.address.state}
                <br />
                CEP {maskCep(order.address.cep)}
              </address>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-1 pb-2">
            {customerPhone && (
              <>
                <a
                  href={`https://wa.me/55${customerPhone}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center rounded-full bg-emerald-50 px-4 text-[15px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 sm:text-[13px] dark:bg-emerald-500/10 dark:text-emerald-300"
                >
                  WhatsApp
                </a>
                <a
                  href={`tel:+55${customerPhone}`}
                  className="border border-mist inline-flex min-h-10 items-center rounded-full px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
                >
                  Ligar {maskPhone(customerPhone)}
                </a>
              </>
            )}
            {!isPickupOrder && (
              <button
                onClick={() =>
                  copy(
                    `${order.address.street}, ${order.address.number}${order.address.complement ? `, ${order.address.complement}` : ''}, ${order.address.neighborhood}, ${order.address.city} - ${order.address.state}, CEP ${maskCep(order.address.cep)}`,
                    'address',
                  )
                }
                className="border border-mist inline-flex min-h-10 items-center rounded-full px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
              >
                {copied === 'address' ? 'Endereço copiado!' : 'Copiar endereço'}
              </button>
            )}
          </div>
          <details className="group border-t border-warm">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[15px] font-medium text-mid sm:text-[13px]">
              Mais dados do cliente
              <Chevron />
            </summary>
            {customer ? (
              <>
                <Row label="E-mail" value={customer.email} />
                {/* Comprou sem cadastro: não tem senha. Para ver o pedido em
                    outro aparelho, usa "Receber link por e-mail" na página dele. */}
                <Row
                  label="Cadastro"
                  value={(customer as { guest?: boolean }).guest ? 'Sem cadastro (link de acesso por e-mail)' : null}
                />
                <Row
                  label="CPF"
                  value={
                    customer.cpf ? customer.cpf : piiFailed ? 'Indisponível agora, tente mais tarde' : 'Não informado'
                  }
                />
                <Row label="Cliente desde" value={formatDateTime(customer.createdAt)} />
                {isPickupOrder && (
                  <Row
                    label="Endereço cadastrado"
                    value={`${order.address.street}, ${order.address.number}, ${order.address.city}/${order.address.state}`}
                  />
                )}
              </>
            ) : (
              <Row label="ID do cliente" value={order.userId} mono />
            )}
          </details>
        </Card>

        {order.status !== 'pending_payment' && paymentCard}

        {/* ── Entrega / Rastreio ── */}
        {order.delivery &&
          !isPickupOrder &&
          (order.delivery.dispatchedAt ||
            order.delivery.estimatedDelivery ||
            (order.delivery.trackingCode && order.status !== 'shipped')) && (
            <Card title="Entrega" icon="truck">
              <Row
                label="Transportadora"
                value={order.delivery.carrier ? carrierNameVendor(order.delivery.carrier) : 'Não definida'}
              />
              <Row
                label="Despachado em"
                value={order.delivery.dispatchedAt ? quando(order.delivery.dispatchedAt) : null}
              />
              <Row
                label="Previsão"
                value={order.delivery.estimatedDelivery ? formatDateTime(order.delivery.estimatedDelivery) : null}
              />
              {/* Pedido a caminho já mostra o código no cartão de ação lá em
                cima; aqui ele aparecia de novo (e uma terceira vez no
                Rastreamento). */}
              {order.delivery.trackingCode && order.status !== 'shipped' && (
                <div className="py-2.5">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[13px] text-faint sm:text-[12px]">Código de rastreio</span>
                    <button
                      onClick={() => copy(order.delivery!.trackingCode!, 'tracking')}
                      className="relative text-[15px] font-semibold text-clay transition-colors after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:text-clay-d sm:text-[12px]"
                    >
                      <SwapText show={copied === 'tracking' ? 'Copiado!' : 'Copiar'} options={['Copiar', 'Copiado!']} />
                    </button>
                  </div>
                  <p className="mb-2 font-mono text-[15px] font-bold text-ink sm:text-[13px]">
                    {order.delivery.trackingCode}
                  </p>
                  {(() => {
                    const url = order.delivery.carrier
                      ? trackingUrl(order.delivery.carrier, order.delivery.trackingCode)
                      : null;
                    return url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[12px]"
                      >
                        Rastrear na transportadora
                      </a>
                    ) : null;
                  })()}
                </div>
              )}
            </Card>
          )}

        {/* ── Rastreamento só depois do envio (antes não há o que rastrear).
             Correios/Jadlog; Uber Direct já tem o card
             próprio "entregador em tempo real" acima, com ETA e link do
             mapa) ── */}
        {order.delivery?.carrier &&
          order.delivery.carrier !== 'pickup' &&
          order.delivery.carrier !== 'manual' &&
          order.delivery.carrier !== 'uber_direct' &&
          (order.delivery.trackingCode || order.status === 'shipped' || order.status === 'delivered') && (
            <section className="bg-paper border border-mist overflow-hidden rounded-2xl">
              <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
                <IconBox size={16} className="shrink-0 text-clay" />
                <h2 className="font-sans text-[15px] font-semibold text-ink">Onde o pacote está</h2>
              </div>
              <div className="px-5 pt-2 pb-4">
                <TrackingTimeline
                  trackingCode={
                    isCorreios(order.delivery.carrier!) && order.delivery.trackingCode
                      ? order.delivery.trackingCode
                      : undefined
                  }
                  orderId={isCorreios(order.delivery.carrier!) && order.delivery.trackingCode ? undefined : order.id}
                  carrierName={carrierNameVendor(order.delivery.carrier!)}
                />
              </div>
            </section>
          )}

        {/* ── Nota fiscal ── */}
        <NfeCard order={order} hasCertificate={hasNfeCert} />

        {/* ── Histórico do pedido ── */}
        <details className="bg-paper border border-mist group overflow-hidden rounded-2xl">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-5 py-3 select-none">
            <IconClock size={16} className="shrink-0 text-clay" />
            <span className="shrink-0 text-[15px] font-semibold text-ink">Histórico</span>
            {timeline[0] && (
              <span className="ml-auto truncate pl-2 text-[13px] text-faint sm:text-[12px]">
                {timelineLabel(timeline[0].status, order)}, {quando(timeline[0].at)}
              </span>
            )}
            <Chevron className="shrink-0" />
          </summary>
          <div className="px-5 pt-1 pb-4">
            {timeline.length === 0 ? (
              <p className="py-3 text-center text-[13px] text-faint sm:text-[12px]">Sem histórico registrado.</p>
            ) : (
              <div className="relative">
                {timeline.length > 1 && <div className="absolute top-4 bottom-4 left-[15px] w-px bg-mist" />}
                <div className="flex flex-col gap-4">
                  {timeline.map((ev, i) => {
                    const TLIcon = TIMELINE_ICON_COMP[ev.status] ?? IconClock;
                    const isLatest = i === 0;
                    const tone = isLatest ? (TIMELINE_TONE[ev.status] ?? TIMELINE_TONE_MUTED) : TIMELINE_TONE_MUTED;
                    return (
                      <div key={i} className="flex items-start gap-3.5">
                        {/* Caixa fixa: ícones de tamanhos diferentes ficam centrados na linha */}
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                          <div
                            className={`border relative z-10 flex shrink-0 items-center justify-center rounded-full transition-colors ${tone} ${isLatest ? 'h-8 w-8' : 'h-7 w-7'}`}
                          >
                            <TLIcon size={isLatest ? 14 : 12} />
                          </div>
                        </div>
                        <div className="flex-1 pt-1">
                          <p
                            className={`leading-snug ${isLatest ? 'text-[15px] font-semibold text-ink sm:text-[13.5px]' : 'text-[15px] font-medium text-mid sm:text-[13px]'}`}
                          >
                            {timelineLabel(ev.status, order)}
                          </p>
                          {ev.note && (
                            <p className="mt-0.5 text-[13px] leading-relaxed text-faint italic sm:text-[12px]">
                              {ev.note}
                            </p>
                          )}
                          <p className="tabular-nums mt-1 text-[13px] text-faint sm:text-[12px]">{quando(ev.at)}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </details>

        {/* ── Info técnica ── */}
        <details className="bg-paper border border-mist group overflow-hidden rounded-2xl">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 px-5 py-3 select-none">
            <IconMaintenance size={15} className="shrink-0 text-faint" />
            <span className="text-[15px] font-medium text-mid sm:text-[13px]">Informações técnicas</span>
            <Chevron className="ml-auto" />
          </summary>
          <div className="px-5 py-1">
            <Row label="ID do pedido" value={order.id} mono />
            <Row label="ID do cliente" value={order.userId} mono />
            {order.payment.method === 'pix' && <Row label="ID da transação" value={order.payment.txId} mono />}
            <Row label="Criado em" value={formatDateTime(order.createdAt)} />
            <Row label="Última atualização" value={order.updatedAt ? formatDateTime(order.updatedAt) : null} />
          </div>
        </details>

        <h2 className="mt-6 px-1 font-sans text-[15px] font-semibold text-mid">Outras ações</h2>

        {/* ── Troca / devolução ── */}
        {order.status !== 'pending_payment' && order.status !== 'payment_expired' && order.status !== 'cancelled' && (
          <div className="flex flex-col gap-2">
            {returnRegistered && (
              <p
                role="status"
                className="border animate-fade-in rounded-xl border-emerald-200 bg-emerald-50 px-3 py-2 text-[15px] text-emerald-700 sm:text-[12px]"
              >
                Registrado. Acompanhe em{' '}
                <Link href="/painel/trocas" className="font-semibold underline">
                  Trocas
                </Link>
                .
              </p>
            )}
            <button
              onClick={() => setReturnModalOpen(true)}
              className="border border-mist flex min-h-12 w-full items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[14px]"
            >
              <IconExchange size={16} /> Registrar troca ou devolução
            </button>
          </div>
        )}

        {/* ── Cancelar pedido (lojista) ── */}
        {/* Fora do bloco do botão: o aviso de "corrida da Uber não cancelada"
            aparece depois que o pedido já virou cancelado. */}
        {cancelOrderError && (
          <p
            role="alert"
            className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
          >
            {cancelOrderError}
          </p>
        )}
        {order.status !== 'cancelled' && order.status !== 'delivered' && (
          <div className="flex flex-col gap-2">
            <button
              onClick={handleCancelOrder}
              disabled={cancellingOrder}
              className="border min-h-12 w-full rounded-xl border-red-200 bg-red-50 py-3 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:text-[14px] dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
            >
              {cancellingOrder ? 'Cancelando…' : 'Cancelar este pedido'}
            </button>
          </div>
        )}

        {/* ── Apagar ── */}
        {/* Vendedor: só cancelado sem dinheiro envolvido (pedido com dinheiro
            fica pros relatórios e o registro de estorno). Admin: qualquer um. */}
        {canDelete && (
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="self-center border-0 bg-transparent py-2 text-[15px] text-red-700 underline underline-offset-2 transition-colors hover:text-red-800 disabled:opacity-50 sm:text-[13px]"
          >
            {deleting
              ? 'Apagando…'
              : order.status === 'cancelled'
                ? 'Apagar este pedido cancelado'
                : 'Apagar este pedido'}
          </button>
        )}
      </div>

      {returnModalOpen && (
        <RegisterReturnModal
          order={order}
          customerName={customer?.name}
          onClose={() => setReturnModalOpen(false)}
          onDone={() => {
            setReturnModalOpen(false);
            setReturnRegistered(true);
          }}
        />
      )}
    </div>
  );
}

// Pedido que chegou a receber dinheiro (pago antes de cancelar, ou pagamento
// que caiu depois do cancelamento) não pode ser apagado.
// Aviso lido pelo leitor de tela depois de cada botão Copiar.
const COPY_MSG: Record<string, string> = {
  pix: 'Código PIX copiado',
  tracking: 'Código de rastreio copiado',
  address: 'Endereço copiado',
};

function hasMoneyHistory(order: Order): boolean {
  return !!order.payment?.paidAt || !!order.payment?.lateCaptureTxId;
}
