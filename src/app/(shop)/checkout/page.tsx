'use client';
import {
  doc,
  onSnapshot,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  collection,
  query,
  where,
  getDocs,
  orderBy,
  limit,
} from 'firebase/firestore';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useState, useCallback, useRef } from 'react';

import { ReservedUnitsNotice } from '@/components/cart/ReservedUnitsNotice';
import { SwapNote } from '@/components/cart/SwapNote';
import { BrandMark, CardBrands, brandName } from '@/components/checkout/CardBrands';
import { CardFields, cardFieldsErrorMessage, type CardFieldsHandle } from '@/components/checkout/CardFields';
import { PIXModal } from '@/components/checkout/PIXModal';
import { CpfLockedHint } from '@/components/contact/CpfLockedHint';
import { WhatsAppInline } from '@/components/contact/WhatsApp';
import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { Checkbox } from '@/components/ui/Checkbox';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Rolling } from '@/components/ui/Rolling';
import { Select } from '@/components/ui/Select';
import { CheckoutSkeleton } from '@/components/ui/Skeleton';
import { readTypedCep } from '@/lib/cart/cartCep';
import { cartProductKey, withCurrentPrices, type PriceChange } from '@/lib/cart/cartPrices';
import { CHECKOUT_LOCK_MS } from '@/lib/cart/constants';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { readShopProducts } from '@/lib/catalog/shopProducts.client';
import { trackBeginCheckout } from '@/lib/content/analytics';
import { LEGAL_VERSION } from '@/lib/content/legal';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { ESPERA_SERVIDOR } from '@/lib/firebase/snapshot.server';
import { findPendingPayments, type PendingCard, type PendingPix } from '@/lib/orders/pendingPayment';
import { publicCardFees, type PublicCardFees } from '@/lib/payments/gatewayFees';
import {
  computePixTotalCents,
  computePixDiscountCents,
  computeCardTotalCents,
  cardInstallmentTotalCents,
  semJurosParcelas,
  cardMinCents,
  maxInstallments,
  effectiveMonthlyRate,
  annualRate,
} from '@/lib/payments/orderPricing';
import { fetchSavedCards, type SavedCard } from '@/lib/payments/savedCards.client';
import { callApi } from '@/lib/platform/callApi';
import { fetchMyPii, saveMyPii } from '@/lib/platform/pii.client';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { isCheckoutPath } from '@/lib/platform/scriptOrigins';
import { userMessage } from '@/lib/platform/userMessage';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import { maskInput } from '@/lib/shared/maskInput';
import {
  maskCep,
  maskCpf,
  maskPhone,
  onlyDigits,
  isValidCpf,
  isValidPhone,
  isValidCep,
  BR_STATES,
} from '@/lib/shared/masks';
import { toAddress, streetLine, cityLine } from '@/lib/shipping/address';
import { estimatedDate } from '@/lib/shipping/deliveryDate';
import type { ShippingOption } from '@/lib/shipping/types';
import { fetchViaCep } from '@/lib/shipping/viaCep';
import { formatCurrency } from '@/lib/utils/format';
import { suggestEmailFix } from '@/lib/validation/emailTypo';
import type { Cart, CartItem, Address, Order } from '@/types';

interface CustomerData {
  name: string;
  cpf: string;
  phone: string;
  email: string;
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Celular colado ou preenchido pelo navegador com o +55 (ou com o 0 da
 *  operadora): sem tirar isso, "+55 47 99999-0000" virava "(55) 47999-9000". */
function phoneDigits(v: string): string {
  let d = onlyDigits(v);
  if ((d.length > 11 && d.startsWith('55')) || /^\s*\+\s*55/.test(v)) d = d.slice(2);
  if (d.length > 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

const phoneMask = (v: string) => maskPhone(phoneDigits(v));

// ── Carrier delivery date estimate ───────────────────────────────────────────

// ── Carrier icon ─────────────────────────────────────────────────────────────
function CarrierIcon({ carrier }: { carrier: string }) {
  const cls = 'w-4 h-4 shrink-0';
  if (carrier === 'pickup') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        className={cls}
      >
        <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    );
  }
  if (carrier === 'uber_direct') {
    return (
      /* moto / scooter icon */
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cls}
      >
        <circle cx="5.5" cy="17.5" r="2.5" />
        <circle cx="18.5" cy="17.5" r="2.5" />
        <path d="M8 17.5h7M15 17.5V9l3 2 2-2" />
        <path d="M6 9l3-4h5l2 4" />
        <path d="M6 9h9" />
      </svg>
    );
  }
  if (carrier.startsWith('jadlog')) {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        className={cls}
      >
        <rect x="1" y="3" width="15" height="13" />
        <path d="M16 8h4l3 3v5h-7V8z" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    );
  }
  // correios_pac, correios_sedex, outros
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={cls}
    >
      <rect x="1" y="3" width="15" height="13" />
      <path d="M16 8h4l3 3v5h-7V8z" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  );
}

const TAG: Record<string, { label: string; cls: string }> = {
  rapido: { label: 'Mais rápido', cls: 'bg-ink/[0.06] text-ink' },
  economico: { label: 'Econômico', cls: 'bg-clay/10 text-clay' },
};

// ── Field components ─────────────────────────────────────────────────────────
function Label({ children, optional, htmlFor }: { children: React.ReactNode; optional?: boolean; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold tracking-[0.03em] text-mid">
      {children}
      {optional && <span className="ml-1.5 font-normal text-faint">opcional</span>}
    </label>
  );
}
/**
 * Erro do campo: abre e fecha a linha em 160 ms. Antes ele sumia de estalo
 * no instante em que o campo ficava certo (ainda digitando) e tudo abaixo
 * subia de uma vez, debaixo do dedo. A mensagem fica até a linha fechar.
 */
function Err({ msg, id }: { msg?: string; id?: string }) {
  const [last, setLast] = useState(msg);
  if (msg && msg !== last) setLast(msg);
  return (
    <div
      aria-hidden={!msg || undefined}
      className={`grid transition-[grid-template-rows,opacity] duration-160 ease-(--ease-standard) motion-reduce:transition-none ${msg ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
    >
      <div className="min-h-0 overflow-hidden">
        <p id={msg ? id : undefined} className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-red-600">
          <svg aria-hidden="true" width="10" height="10" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
              clipRule="evenodd"
            />
          </svg>
          {last}
        </p>
      </div>
    </div>
  );
}
function Input({
  id,
  value,
  onChange,
  onBlur,
  placeholder,
  type = 'text',
  inputMode,
  maxLength,
  required,
  hasError,
  disabled,
  readOnly,
  autoComplete,
  isValid,
  autoCapitalize,
  spellCheck,
  enterKeyHint = 'next',
  mask,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  required?: boolean;
  hasError?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
  /** Quando o campo está de fato certo (CPF com dígitos válidos etc.). Sem
   *  isso o ✓ verde aparecia pra qualquer coisa digitada, até "123". */
  isValid?: boolean;
  autoCapitalize?: string;
  spellCheck?: boolean;
  /** Rótulo do Enter no teclado do celular. O Enter leva ao próximo campo
   *  da etapa (e, no último, avança), ver onFieldEnter. */
  enterKeyHint?: React.InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  /** Máscara (CPF, celular, CEP): aplicada sem o cursor pular para o fim. */
  mask?: (v: string) => string;
}) {
  const valid = !hasError && (isValid ?? value.trim().length > 0);
  return (
    <div className="relative">
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        aria-invalid={hasError || undefined}
        aria-describedby={hasError && id ? `${id}-err` : undefined}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        spellCheck={spellCheck}
        enterKeyHint={enterKeyHint}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={e => onChange(mask ? maskInput(e, value, mask) : e.target.value)}
        onBlur={onBlur}
        className={`border w-full rounded-xl px-3.5 py-3 text-sm text-ink transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-faint focus:outline-none ${
          hasError
            ? 'border-red-400 bg-red-50/40 focus:border-red-400 focus:ring-2 focus:ring-red-100'
            : valid
              ? 'bg-white border-emerald-400 focus:border-ink/40 focus:ring-2 focus:ring-ink/5 dark:bg-warm'
              : 'border-mist bg-white focus:border-ink/40 focus:ring-2 focus:ring-ink/5 dark:bg-warm'
        } read-only:!bg-warm/60 read-only:text-mid disabled:bg-paper disabled:text-faint`}
      />
      {valid && (
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-emerald-500"
        >
          <polyline className="check-draw" points="20 6 9 17 4 12" />
        </svg>
      )}
    </div>
  );
}

// ── Accordion section ─────────────────────────────────────────────────────────
function Section({
  num,
  label,
  done,
  open,
  onEdit,
  summary,
  children,
}: {
  num: number;
  label: string;
  done?: boolean;
  open: boolean;
  onEdit?: () => void;
  summary?: string;
  children: React.ReactNode;
}) {
  // Seção concluída e fechada: o cabeçalho inteiro vira o botão "Editar".
  const editable = !!done && !open && !!onEdit;
  const HeaderTag = editable ? 'button' : 'div';
  return (
    <div
      className={`border scroll-mt-36 overflow-hidden rounded-2xl transition-colors ${open ? 'border-ink/20' : 'border-mist'}`}
    >
      <HeaderTag
        {...(editable ? { type: 'button' as const, onClick: onEdit } : {})}
        className={`flex w-full items-center gap-3 px-5 py-4 text-left ${editable ? 'cursor-pointer transition-colors hover:bg-paper/60' : ''}`}
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
            done && !open ? 'bg-clay text-paper' : open ? 'bg-ink text-paper' : 'border-mist border-2 text-faint'
          }`}
        >
          {done && !open ? (
            <svg
              aria-hidden="true"
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            num
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`co-step-${num}`}
            tabIndex={-1}
            className={`font-display text-[1.15rem] leading-none font-normal transition-colors focus:outline-none ${open ? 'text-ink' : done ? 'text-mid' : 'text-faint'}`}
          >
            {label}
          </h2>
          {/* Etapa concluída e fechada: mostra o que foi preenchido, pra
              conferir sem abrir (principalmente quando veio do perfil). */}
          {editable && summary && <p className="mt-1.5 truncate text-[12.5px] text-faint">{summary}</p>}
        </div>
        {editable && (
          // Sem aria-label no botão: o nome dele é o título + o resumo + "Editar".
          <span className="shrink-0 text-xs font-semibold text-clay transition-colors hover:text-clay-d">Editar</span>
        )}
      </HeaderTag>
      {open && (
        <div data-step-body className="animate-fade-in px-5 pb-5">
          {children}
        </div>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function CheckoutPage() {
  // Aceita o convidado ("comprar sem cadastro"): ele informa o e-mail e
  // aceita os termos aqui, na identificação.
  const { buyer: user, isGuest, loading, logout } = useAuth();
  const { requireAuth } = useAuthModal();
  const [termsOk, setTermsOk] = useState(false);
  // Convidado que já comprou neste aparelho: o formulário vem preenchido com
  // os dados dele, e só aí cabe o "Não é você? Sair". Para quem nunca se
  // identificou, sair só jogava fora o carrinho.
  const [guestSaved, setGuestSaved] = useState(false);
  const formTouched = useRef(false);
  // CPF travado depois da primeira compra paga (lib/orders/cpfLock.ts).
  const [cpfLocked, setCpfLocked] = useState(false);
  const router = useRouter();

  const [cart, setCart] = useState<Cart | null>(null);
  // Preço que mudou desde que o item entrou no carrinho (já atualizado nele).
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number } | null>(null);
  const beginCheckoutTracked = useRef(false);
  const [cartLoading, setCL] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1); // 1=dados, 2=endereço, 3=entrega
  const [s1done, setS1Done] = useState(false);
  const [s2done, setS2Done] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const [addr, setAddr] = useState<Address>({
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: '',
  });
  const [customer, setCustomer] = useState<CustomerData>({ name: '', cpf: '', phone: '', email: '' });
  // "gmial.com": o mesmo aviso do cadastro (lib/validation/emailTypo.ts).
  const emailSuggestion = isGuest ? suggestEmailFix(customer.email) : null;
  const [cepLoading, setCepL] = useState(false);
  // CEP que o ViaCEP disse não existir (aviso logo abaixo do campo).
  const [cepMiss, setCepMiss] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiErr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Trava síncrona contra o clique duplo: o estado só muda no próximo
  // render, e dois cliques no mesmo quadro passavam os dois.
  const submittingRef = useRef(false);
  const setSub = useCallback((v: boolean) => {
    submittingRef.current = v;
    setSubmitting(v);
  }, []);
  // Servidor respondeu que o valor mudou (cupom que caiu, preço ou frete
  // novo): refaz a conferência do cupom e dos preços desta tela.
  const [refreshTick, setRefreshTick] = useState(0);
  // Vendas pausadas no painel: mostra o aviso e não deixa pagar (o servidor
  // também recusa). O carrinho e os dados continuam salvos.
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  // Teto de peças por cliente em pedidos não pagos (0 = ainda não carregou).
  const [unitLimit, setUnitLimit] = useState(0);
  useEffect(() => {
    void fetchPublicSettings().then(d => {
      setPausedNotice(typeof d.salesPausedNotice === 'string' ? d.salesPausedNotice : null);
      setUnitLimit(Math.max(0, Number(d.maxReservedUnits) || 0));
    });
  }, []);
  const [pixData, setPixData] = useState<{
    txId: string;
    qrCode: string;
    copyPaste: string;
    orderId: string;
    expiresAt?: string;
    totalCents?: number;
  } | null>(null);
  // Com o PIX na tela, o carrinho esvazia quando o pagamento confirma.
  // Sem essa trava o listener abaixo mandava pro /carrinho e o cliente
  // nunca via o "Pagamento recebido".
  const pixShownRef = useRef(false);
  // PIX gerado há pouco e ainda não pago (ex: a pessoa recarregou a página
  // ou voltou depois): mostra um aviso pra pagar esse em vez de gerar outro.
  const [openPix, setOpenPix] = useState<PendingPix | null>(null);
  // Idem para o cartão: quem volta da página de pagamento pelo navegador
  // encontra o pedido aberto, com o link para retomar ou cancelar.
  const [openCard, setOpenCard] = useState<PendingCard | null>(null);
  const [cardCancelling, setCardCancelling] = useState(false);
  const [cardCancelErr, setCardCancelErr] = useState('');
  // Volta pelo navegador (página do cache): busca os pendentes de novo.
  const [pendingTick, setPendingTick] = useState(0);
  const apiErrorRef = useRef<HTMLDivElement>(null);
  // O erro aparece no topo do formulário e o botão de pagar fica no fim:
  // no celular parecia que nada tinha acontecido.
  useEffect(() => {
    if (apiError) apiErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [apiError]);
  const [payMethod, setPayMethod] = useState<'pix' | 'credit'>('pix');
  const [installments, setInstall] = useState(1);
  // Cartão no próprio site: chave pública (pk_) do abacatepay.js. Sem ela,
  // ou se o formulário não carregar, o cartão vai para a página da AbacatePay.
  const [cardKey, setCardKey] = useState<string | null>(null);
  const [cardCanPay, setCardCanPay] = useState(false);
  const cardRef = useRef<CardFieldsHandle>(null);
  // Chegou por navegação do React (login, link de outra página): o
  // documento continua com a política de segurança (CSP) da página de onde
  // veio, que não deixa o formulário do cartão carregar. Abre o checkout
  // como página inteira, uma vez, antes de qualquer dado ser digitado.
  useEffect(() => {
    const first = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (first && !isCheckoutPath(new URL(first.name).pathname)) window.location.replace(window.location.href);
  }, []);
  useEffect(() => {
    fetch('/api/payment/card-config')
      .then(r => r.json())
      .then(d => setCardKey(typeof d.publicKey === 'string' ? d.publicKey : null))
      .catch(() => {});
  }, []);
  // Cartões salvos da conta (convidado não tem). `cardChoice` é o id do
  // cartão salvo escolhido ou 'new' (digitar outro); `saveCard` é a caixa
  // "Salvar este cartão", desmarcada por padrão.
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [cardChoice, setCardChoice] = useState<string>('new');
  const [saveCard, setSaveCard] = useState(false);

  const [shippingOptions, setShipOpts] = useState<ShippingOption[]>([]);
  const [selectedShipping, setSelShip] = useState<ShippingOption | null>(null);
  const [shippingLoading, setShipLoad] = useState(false);
  const [shippingError, setShipErr] = useState('');
  const [quotedCep, setQuotedCep] = useState('');

  // Configurações de desconto PIX vindas do servidor (painel → settings)
  const [pixThresholdCents, setPixThreshold] = useState(180000);
  const [cardMin, setCardMin] = useState(cardMinCents());
  const [pixDiscountPct, setPixDiscountPct] = useState(10);
  // Regra do desconto já veio do servidor (o "falta pouco" não aparece com o valor padrão).
  const [pixRuleLoaded, setPixRuleLoaded] = useState(false);
  const [cardFees, setCardFees] = useState<PublicCardFees>(() => publicCardFees(undefined));

  // CEP da última cotação pedida: a resposta de um CEP anterior que chega
  // depois (trocou o CEP com a cotação em andamento) não vale mais.
  const quoteCepRef = useRef('');
  const quoteShipping = useCallback(
    async (cep: string, opts: { force?: boolean; keep?: string } = {}) => {
      const clean = onlyDigits(cep);
      if (clean.length !== 8 || (clean === quotedCep && !opts.force)) return;
      quoteCepRef.current = clean;
      const stale = () => quoteCepRef.current !== clean;
      setShipLoad(true);
      setShipErr('');
      setShipOpts([]);
      setSelShip(null);
      try {
        const token = await auth.currentUser!.getIdToken();
        const res = await fetch('/api/shipping/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ destCep: clean }),
        });
        if (!res.ok) {
          const msg = (await res.json().catch(() => ({}))).error ?? 'Erro ao calcular frete';
          if (!stale()) setShipErr(msg);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (stale()) return;
        const options = (Array.isArray(data.options) ? data.options : []) as ShippingOption[];
        setShipOpts(options);
        // Nunca pré-seleciona a retirada: quem passa rápido pagaria por uma
        // retirada sem perceber. Marca a entrega mais barata (ou, ao cotar de
        // novo o mesmo CEP, a que a pessoa já tinha escolhido).
        setSelShip(options.find(o => o.carrier === opts.keep) ?? options.find(o => o.carrier !== 'pickup') ?? null);
        setQuotedCep(clean);
      } catch {
        if (!stale()) setShipErr('Não foi possível calcular o frete. Tente novamente.');
      } finally {
        if (!stale()) setShipLoad(false);
      }
    },
    [quotedCep],
  );

  // "Montar junto" ligado: trava o carrinho para quem tem o link enquanto o
  // dono está aqui (renova a cada 5 min; some ao voltar pro carrinho ou
  // sozinha depois de CHECKOUT_LOCK_MS).
  useEffect(() => {
    if (!user) return;
    const ref = doc(db, 'carts', user.uid);
    const lock = () =>
      getDoc(ref)
        .then(snap => {
          if (snap.data()?.share?.token) return updateDoc(ref, { 'share.lockedUntil': Date.now() + CHECKOUT_LOCK_MS });
        })
        .catch(() => {});
    lock();
    const t = setInterval(lock, 5 * 60_000);
    return () => clearInterval(t);
  }, [user]);

  useEffect(() => {
    if (loading) return;
    // Volta pro checkout depois do login (antes caía na home).
    // replace: com push, Voltar no login reabria o checkout, que mandava
    // pro login de novo.
    // Visitante sem sessão não tem carrinho: o carrinho explica e oferece entrar.
    if (!user) {
      router.replace('/carrinho');
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'carts', user.uid),
      ESPERA_SERVIDOR,
      snap => {
        if (!snap.exists() || !snap.data()?.items?.length) {
          // Só com a resposta do servidor: o item que acabou de entrar (numa
          // transação, que não passa pelo cache) ainda não está no cache do
          // aparelho, e o "Comprar agora" voltava para o carrinho vazio.
          if (snap.metadata.fromCache) return;
          if (!pixShownRef.current) router.replace('/carrinho');
          return;
        }
        const c = snap.data() as Cart;
        setCart(c);
        setCL(false);
        if (!beginCheckoutTracked.current) {
          beginCheckoutTracked.current = true;
          trackBeginCheckout(
            c.items.map(i => ({
              sku: i.sku,
              productId: i.productId,
              productName: i.productName,
              unitPriceCents: i.unitPrice,
              quantity: i.quantity,
            })),
            c.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
          );
        }
      },
      () => {
        // Leitura do carrinho falhou: sem isso o esqueleto ficava pra sempre.
        setCL(false);
        setApiErr('Não conseguimos carregar seu carrinho. Verifique a conexão e recarregue a página.');
      },
    );
    // CPF e telefone vêm da API (criptografados no banco, ver lib/platform/piiCrypto.ts).
    Promise.all([
      getDoc(doc(db, 'users', user.uid)),
      fetchMyPii(user).catch(() => ({ cpf: '', phone: '', cpfLocked: false })),
    ])
      .then(([s, pii]) => {
        const d = s.data();
        setGuestSaved(user.isAnonymous && !!(d?.name || d?.email));
        const norm = toAddress(d?.address);
        // Sem endereço salvo: o CEP digitado no produto ou no carrinho para ver
        // o frete já vem aqui, com a rua buscada (antes digitava de novo). Vale
        // mesmo com a identificação já tocada: só preenche o que está vazio.
        const typed = norm ? '' : readTypedCep();
        if (typed) {
          setAddr(a => (a.cep ? a : { ...a, cep: maskCep(typed) }));
          fetchViaCep(typed)
            .then(v => {
              if (v) {
                setAddr(a =>
                  onlyDigits(a.cep) !== typed
                    ? a
                    : {
                        ...a,
                        street: a.street || v.street,
                        neighborhood: a.neighborhood || v.neighborhood,
                        city: a.city || v.city,
                        state: a.state || v.state,
                      },
                );
              }
            })
            .catch(() => {
              /* ViaCEP fora: a pessoa completa à mão */
            });
        }
        // CPF travado: fica o da conta, mesmo se já começou a digitar.
        const locked = !!pii.cpfLocked && !!pii.cpf;
        setCpfLocked(locked);
        if (locked) setCustomer(c => ({ ...c, cpf: maskCpf(pii.cpf) }));
        // A pessoa já começou a digitar (rede lenta): não sobrescreve nem pula etapa.
        if (formTouched.current) return;
        const savedAddr: Address | null = norm ? { ...norm, cep: maskCep(norm.cep) } : null;
        if (savedAddr) setAddr(savedAddr);
        const c = {
          name: d?.name ?? user.displayName ?? '',
          cpf: pii.cpf ? maskCpf(pii.cpf) : '',
          phone: pii.phone ? maskPhone(pii.phone) : '',
          // Convidado: o e-mail que ele deu numa compra anterior (servidor).
          email: user.email ?? (typeof d?.email === 'string' ? d.email : ''),
        };
        // Aceite só vale se for da versão atual dos termos.
        const consentCurrent = d?.lgpdConsent?.version === LEGAL_VERSION;
        const guestOk = !user.isAnonymous || (EMAIL_RE.test(c.email) && consentCurrent);
        if (user.isAnonymous && consentCurrent) setTermsOk(true);
        setCustomer(c);
        // Dados e endereço já salvos e válidos (compra anterior ou perfil):
        // pula direto para entrega e pagamento. As etapas fechadas mostram o
        // resumo e continuam editáveis.
        const step1Ok = !!c.name.trim() && isValidCpf(c.cpf) && isValidPhone(c.phone) && guestOk;
        const step2Ok =
          !!savedAddr &&
          isValidCep(savedAddr.cep) &&
          !!savedAddr.street.trim() &&
          !!savedAddr.number.trim() &&
          !!savedAddr.neighborhood.trim() &&
          !!savedAddr.city.trim() &&
          !!savedAddr.state;
        if (step1Ok) {
          setS1Done(true);
          if (step2Ok) {
            setS2Done(true);
            setStep(3);
          } else setStep(2);
        }
      })
      .catch(() => {});
    // Buscar configurações de desconto PIX do servidor
    fetch('/api/checkout/pix-discount')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d) {
          setPixThreshold(d.pixDiscountThresholdCents);
          setPixDiscountPct(d.pixDiscountPct);
          setPixRuleLoaded(true);
          if (typeof d.cardMinCents === 'number') setCardMin(d.cardMinCents);
          if (d.cardFees) setCardFees(publicCardFees(d.cardFees));
        }
      })
      .catch(() => {
        /* mantém defaults */
      });
    return unsub;
  }, [user, loading, router]);

  useEffect(() => {
    // CEP válido (digitado ou do endereço salvo) dispara a cotação no servidor.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isValidCep(addr.cep) && !quotedCep) quoteShipping(addr.cep);
  }, [addr.cep, quotedCep, quoteShipping]);

  // Produto pode ter sido desativado ou excluído do catálogo depois de já
  // estar no carrinho — sem essa checagem aqui, a pessoa preenchia o
  // checkout inteiro (endereço, entrega) só pra falhar no ultimo passo
  // (geração do pagamento). A pagina /carrinho ja bloqueia isso, então
  // só reenvia pra lá quando detecta um item indisponível.
  // Lido no Firestore (não no catálogo em cache): o preço daqui é o que o
  // servidor cobra. Só relê quando muda a lista de produtos (ou o botão de
  // atualizar), não a cada mudança no documento do carrinho.
  const productKey = cartProductKey(cart?.items ?? []);
  useEffect(() => {
    if (!productKey) return;
    const productIds = productKey.split(',');
    let cancelled = false;
    // As regras só deixam o cliente ler produto à venda: inativo ou excluído
    // é recusado e conta como indisponível (lib/catalog/shopProducts.client). Antes,
    // uma consulta por id com `in`, recusada inteira nesse caso.
    readShopProducts(productIds)
      .then(reads => {
        if (cancelled) return;
        if (reads.some(r => !r.active)) {
          router.replace('/carrinho');
          return;
        }
        // Preço mudou desde que o item entrou: o resumo passa a mostrar o que
        // o servidor vai cobrar (no cartão, o "valor mudou" se repetia).
        const prices = new Map(
          reads.flatMap(r => (typeof r.price === 'number' ? [[r.id, r.price] as [string, number]] : [])),
        );
        if (!user) return;
        // Sobre o carrinho atual: quem tem o link pode ter mexido nele
        // agora, e gravar a lista desta tela apagaria a mudança.
        const ref = doc(db, 'carts', user.uid);
        runTransaction(db, async tx => {
          const fresh = await tx.get(ref);
          const next = withCurrentPrices((fresh.data()?.items ?? []) as CartItem[], prices);
          if (next) {
            setPriceChanges(next.changes);
            tx.update(ref, { items: next.items });
          }
        }).catch(() => {});
      })
      .catch(() => {
        /* falha na checagem não deve travar o checkout */
      });
    return () => {
      cancelled = true;
    };
  }, [productKey, router, user, refreshTick]);

  async function lookupCep(raw: string) {
    const c = onlyDigits(raw);
    if (c.length !== 8) return;
    setCepL(true);
    try {
      const d = await fetchViaCep(c);
      // Só aplica se o CEP no campo ainda é este: a resposta de um CEP
      // digitado antes não sobrescreve o endereço do atual.
      if (d) {
        setAddr(a =>
          onlyDigits(a.cep) !== c
            ? a
            : {
                ...a,
                street: d.street,
                neighborhood: d.neighborhood,
                city: d.city || a.city,
                state: d.state || a.state,
              },
        );
      } else setCepMiss(c);
      // Rua achada: o foco segue para o número, que é o que falta, se a
      // pessoa ainda está no CEP (não puxa quem já foi para outro campo).
      if (d?.street) {
        requestAnimationFrame(() => {
          const num = document.getElementById('co-number') as HTMLInputElement | null;
          if (num && !num.value && document.activeElement?.id === 'co-cep') num.focus();
        });
      }
    } catch {
      // ViaCEP fora do ar ou sem internet: a pessoa preenche o endereço à mão.
    } finally {
      setCepL(false);
    }
    quoteShipping(raw);
  }

  // Mensagem de erro de cada campo com o valor atual (undefined = ok).
  function fieldError(key: string): string | undefined {
    switch (key) {
      case 'name':
        return customer.name.trim() ? undefined : 'Informe seu nome completo';
      case 'email':
        return EMAIL_RE.test(customer.email.trim()) ? undefined : 'Informe um e-mail válido';
      case 'terms':
        return termsOk ? undefined : 'Aceite os termos para continuar';
      case 'cpf':
        return isValidCpf(customer.cpf) ? undefined : 'Confira os 11 dígitos do CPF';
      case 'phone':
        return isValidPhone(customer.phone) ? undefined : 'Informe o celular com DDD';
      case 'cep':
        return isValidCep(addr.cep) ? undefined : 'Confira o CEP (8 dígitos)';
      case 'street':
        return addr.street.trim() ? undefined : 'Informe o logradouro';
      case 'number':
        return addr.number.trim() ? undefined : 'Informe o número (ou S/N)';
      case 'neighborhood':
        return addr.neighborhood.trim() ? undefined : 'Informe o bairro';
      case 'city':
        return addr.city.trim() ? undefined : 'Informe a cidade';
      case 'state':
        return addr.state ? undefined : 'Escolha o estado';
    }
  }
  // Erros só aparecem depois de tentar avançar, e somem sozinhos assim que
  // o campo é corrigido (antes ficavam até clicar em Continuar de novo).
  const shownErrors: Record<string, string | undefined> = Object.fromEntries(
    Object.keys(errors).map(k => [k, fieldError(k)]),
  );
  function runValidation(keys: string[]): boolean {
    const e: Record<string, string> = {};
    for (const k of keys) {
      const m = fieldError(k);
      if (m) e[k] = m;
    }
    setErrors(e);
    const first = keys.find(k => e[k]);
    // Leva o foco (e a tela) até o primeiro campo com problema.
    if (first) requestAnimationFrame(() => document.getElementById(`co-${first}`)?.focus());
    return !first;
  }
  function validateStep1(): boolean {
    return runValidation(isGuest ? ['name', 'email', 'cpf', 'phone', 'terms'] : ['name', 'cpf', 'phone']);
  }
  function validateStep2(): boolean {
    return runValidation(['cep', 'street', 'number', 'neighborhood', 'city', 'state']);
  }

  // Troca de etapa leva o foco ao título da etapa aberta: antes caía no
  // <body> e o leitor de tela não anunciava a mudança.
  // Veio pelo Enter do teclado (o "próximo" do celular): o foco vai direto
  // para o primeiro campo vazio da etapa nova. O teclado continua aberto e
  // já troca para o certo (numérico no CEP); antes ele fechava no título e
  // a pessoa tocava no CEP para abrir de novo. Pelo botão, segue no título.
  function goToStep(n: 1 | 2 | 3, toField = false) {
    setStep(n);
    requestAnimationFrame(() => {
      const h = document.getElementById(`co-step-${n}`);
      const body = h?.closest('.scroll-mt-36')?.querySelector('[data-step-body]');
      const empty = toField
        ? Array.from(
            body?.querySelectorAll<HTMLInputElement>('input:not([type=checkbox]):not([readonly]):not([disabled])') ??
              [],
          ).find(i => !i.value)
        : undefined;
      (empty ?? h)?.focus({ preventScroll: true });
      h?.closest('.scroll-mt-36')?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
  }
  // Guarda cada etapa no perfil ao concluir (antes só ao pagar): quem sai e
  // volta não precisa digitar de novo, e o checkout já abre adiantado.
  function saveProgress(data: Record<string, unknown>) {
    if (!user) return;
    setDoc(doc(db, 'users', user.uid), data, { merge: true }).catch(() => {});
  }
  function advanceToStep2(viaEnter = false) {
    if (!validateStep1()) return;
    saveProgress({ name: customer.name.trim() });
    if (user) saveMyPii(user, { cpf: onlyDigits(customer.cpf), phone: onlyDigits(customer.phone) }).catch(() => {});
    setS1Done(true);
    goToStep(2, viaEnter);
  }
  // Enter (o "próximo" do teclado do celular) nas etapas 1 e 2: vai para o
  // campo seguinte e, no último, avança. Antes não fazia nada: o formulário
  // só tem botão de enviar na última etapa.
  function onFieldEnter(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || step === 3) return;
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || el.type === 'checkbox') return;
    e.preventDefault();
    const fields = Array.from(
      el
        .closest('[data-step-body]')
        ?.querySelectorAll<HTMLElement>('input:not([type=checkbox]):not([readonly]):not([disabled]), #co-state') ?? [],
    );
    const next = fields[fields.indexOf(el) + 1];
    if (next) next.focus();
    else if (step === 1) advanceToStep2(true);
    else advanceToStep3(true);
  }
  function advanceToStep3(viaEnter = false) {
    if (!validateStep2()) return;
    saveProgress({ address: { ...addr, cep: onlyDigits(addr.cep) } });
    setS2Done(true);
    goToStep(3, viaEnter);
    if (isValidCep(addr.cep)) quoteShipping(addr.cep);
  }

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getDocs(query(collection(db, 'orders'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'), limit(5)))
      .then(snap => {
        if (cancelled) return;
        const { pix, card } = findPendingPayments(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
        setOpenPix(pix);
        setOpenCard(card);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, pendingTick]);

  async function cancelOpenCard() {
    if (!openCard) return;
    const { confirmed } = await confirmDialog({
      message: 'Cancelar este pedido?',
      detail: 'O pagamento no cartão não foi concluído. Esta ação não pode ser desfeita.',
      confirmLabel: 'Cancelar pedido',
      cancelLabel: 'Manter o pedido',
      variant: 'danger',
    });
    if (!confirmed) return;
    setCardCancelling(true);
    setCardCancelErr('');
    try {
      const { res, data } = await callApi(`/api/orders/${openCard.id}/cancel`, { method: 'POST' });
      if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Não foi possível cancelar. Tente de novo.');
      setOpenCard(null);
    } catch (err) {
      setCardCancelErr(userMessage(err, 'Não foi possível cancelar. Tente de novo.'));
    } finally {
      setCardCancelling(false);
    }
  }

  useEffect(() => {
    if (!user || isGuest) return;
    let cancelled = false;
    fetchSavedCards()
      .then(cards => {
        if (cancelled) return;
        setSavedCards(cards);
        // Já vem escolhido o cartão padrão, como nas lojas grandes.
        if (cards[0]) setCardChoice(cards[0].id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, isGuest]);

  // Voltar do pagamento pelo botão do navegador restaura a página do cache
  // com o botão ainda em "enviando": libera de novo.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setSub(false);
        setPendingTick(t => t + 1);
      }
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [setSub]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || pausedNotice || !selectedShipping || !user || !cart) return;
    // Revalida tudo antes de pagar: dá para reabrir uma etapa já concluída,
    // mexer nela e pular para o pagamento pelo cabeçalho de outra etapa.
    if (!validateStep1()) {
      setS1Done(false);
      goToStep(1);
      return;
    }
    if (!validateStep2()) {
      setS2Done(false);
      goToStep(2);
      return;
    }
    setSub(true);
    setApiErr('');
    try {
      const token = await auth.currentUser!.getIdToken();
      if (isGuest) {
        // E-mail e aceite dos termos do convidado: só o servidor grava.
        const g = await fetch('/api/auth/guest-profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            email: customer.email.trim(),
            acceptTerms: termsOk,
            recaptchaToken: await getRecaptchaToken('guest_checkout'),
          }),
        });
        if (!g.ok) throw new Error((await g.json().catch(() => ({}))).error ?? 'Confira o e-mail e tente de novo.');
      }
      await setDoc(doc(db, 'users', user.uid), { address: addr, name: customer.name }, { merge: true });
      // O pagamento lê o CPF e o telefone do perfil: grava antes de cobrar.
      await saveMyPii(user, { cpf: onlyDigits(customer.cpf), phone: onlyDigits(customer.phone) });

      if (payMethod === 'pix') {
        const res = await fetch('/api/payment/create-pix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ address: addr, shipping: selectedShipping, pixDiscount }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? 'Erro ao gerar PIX. Tente novamente.');
        pixShownRef.current = true;
        setPixData(data);
      } else if (savedChosen) {
        await payOnSite(token, { savedCardId: savedChosen.id });
        return;
      } else if (cardKey) {
        await payCardOnSite(token);
        return;
      } else {
        const res = await fetch('/api/payment/create-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ address: addr, shipping: selectedShipping, installments }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error ?? 'Erro ao gerar checkout. Tente novamente.');
        // Fica "enviando" até a página do pagamento abrir: antes o botão
        // voltava a ficar clicável durante o redirecionamento e um segundo
        // clique criava outro pedido.
        window.location.assign(d.checkoutUrl);
        return;
      }
      setSub(false);
    } catch (err: unknown) {
      setApiErr(userMessage(err, 'Erro ao finalizar pedido.'));
      setSub(false);
    }
  }

  async function payCardOnSite(token: string) {
    if (!cardRef.current || !cardCanPay) throw new Error('Preencha todos os dados do cartão.');
    const payer = {
      name: customer.name.trim(),
      email: (customer.email || user?.email || '').trim(),
      taxId: onlyDigits(customer.cpf),
      cellphone: onlyDigits(customer.phone),
    };
    let cardToken: string;
    try {
      // O 3DS, quando o banco pede, abre por cima da página e só volta no fim.
      ({ token: cardToken } = await cardRef.current.tokenize(payer, {
        street: addr.street,
        number: addr.number,
        city: addr.city,
        state: addr.state,
        zipCode: onlyDigits(addr.cep),
      }));
    } catch (err) {
      throw new Error(cardFieldsErrorMessage(err));
    }
    await payOnSite(token, { cardToken, ...(saveCard && !isGuest ? { saveCard: true } : {}) });
  }

  /** Cobra no próprio site: cartão digitado agora (ctok_) ou um salvo. */
  async function payOnSite(token: string, card: { cardToken: string; saveCard?: true } | { savedCardId: string }) {
    const res = await fetch('/api/payment/create-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        address: addr,
        shipping: selectedShipping,
        installments,
        ...card,
        expectedTotalCents: creditTotal,
        customer: {
          name: customer.name.trim(),
          taxId: onlyDigits(customer.cpf),
          cellphone: onlyDigits(customer.phone),
        },
      }),
    });
    const d = await res.json().catch(() => ({}));
    // Cartão salvo que não vale mais: sai da lista e o formulário aparece.
    if (d.code === 'SAVED_CARD_GONE' && 'savedCardId' in card) {
      setSavedCards(list => list.filter(c => c.id !== card.savedCardId));
      setCardChoice('new');
    }
    // Endereço novo: o cartão é digitado uma vez (com o 3DS do banco) e o
    // salvo fica liberado para este endereço.
    if (d.code === 'SAVED_CARD_NEW_ADDRESS') setCardChoice('new');
    if (res.ok && d.orderId) {
      // Aprovado: confirmação no pedido. Em análise: o pedido mostra o status
      // e muda sozinho quando a AbacatePay responder.
      router.push(d.status === 'paid' ? `/pedidos/${d.orderId}?pago=1` : `/pedidos/${d.orderId}`);
      return;
    }
    // Conta sem cartão no site (ou chave errada): volta para a página da AbacatePay.
    if (d.code === 'UNAVAILABLE') setCardKey(null);
    // Valor do servidor diferente do da tela: sem atualizar a tela, cada
    // nova tentativa ia com o mesmo total errado e voltava com o mesmo erro.
    if (d.code === 'AMOUNT_CHANGED') {
      setRefreshTick(t => t + 1);
      void quoteShipping(addr.cep, { force: true, keep: selectedShipping?.carrier });
    }
    throw new Error(d.error ?? 'Não foi possível concluir o pagamento. Tente novamente.');
  }

  const items = cart?.items ?? [];
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const shipCents = selectedShipping?.priceCents ?? 0;
  // Mesmas funções que o servidor usa pra cobrar (lib/payments/orderPricing): antes
  // esta tela ignorava o cupom do carrinho e os juros do parcelamento, e o
  // valor cobrado saía diferente do mostrado.
  const couponDiscount =
    couponApplied && couponApplied.code === (cart?.couponCode ?? null) ? couponApplied.discount : 0;
  const pixDiscount = computePixDiscountCents(
    subtotal,
    { pixDiscountThresholdCents: pixThresholdCents, pixDiscountPct },
    couponDiscount,
  );
  const pixTotal = computePixTotalCents({
    productsCents: subtotal,
    pixDiscountCents: pixDiscount,
    couponDiscountCents: couponDiscount,
    shippingCents: shipCents,
  });
  const cardArgs = { productsCents: subtotal, couponDiscountCents: couponDiscount, shippingCents: shipCents };
  // Total cobrado em n parcelas (mesma conta do servidor) e o pedido sem taxa.
  const cardTotalFor = (n: number) => cardInstallmentTotalCents(cardArgs, n, cardFees);
  const creditBase = computeCardTotalCents(cardArgs);
  // Cartão salvo escolhido (o mínimo da AbacatePay é R$ 1,00).
  const savedChosen = savedCards.find(c => c.id === cardChoice) ?? null;
  const creditTotal = cardTotalFor(installments);
  const total = payMethod === 'pix' ? pixTotal : creditTotal;
  const totalItems = items.reduce((s, i) => s + i.quantity, 0);
  // Cartão e parcelamento: mesma regra do servidor (lib/payments/orderPricing).
  const cardAllowed = creditBase >= cardMin;
  const maxInstall = maxInstallments(creditBase);
  // Carrinho, cupom ou frete mudou e a escolha deixou de valer: volta para o
  // que o servidor aceita (antes ia e voltava com erro na hora de pagar).
  if (payMethod === 'credit' && !cardAllowed && subtotal > 0) setPayMethod('pix');
  if (installments > maxInstall) setInstall(maxInstall);
  const installVal = Math.round(creditTotal / installments);
  // Quanto o PIX sai mais barato que o cartão à vista (desconto do PIX e a
  // taxa da operadora, que só o cartão tem). É o que incentiva o PIX.
  const pixSaves = cardAllowed ? Math.max(0, cardTotalFor(1) - pixTotal) : 0;
  // Falta pouco para ganhar o desconto do PIX (regra: produtos acima do mínimo).
  const pixMissing =
    pixRuleLoaded && pixDiscount === 0 && pixThresholdCents > 0 && pixDiscountPct > 0 && subtotal > 0
      ? pixThresholdCents - subtotal
      : 0;
  // Até 3x o total é o mesmo (sem juros); de 4x, a diferença é juros.
  const noFeeInstall = semJurosParcelas(cardArgs);
  const semJurosTotal = cardTotalFor(noFeeInstall);
  const jurosFor = (n: number) => cardTotalFor(n) - semJurosTotal;
  // Resumo: taxa do cartão (igual de 1x a 3x) e, de 4x, os juros.
  const creditFees = jurosFor(installments);
  const cardFeeCents = semJurosTotal - creditBase;
  // Taxa efetiva ao mês e ao ano dos juros do parcelamento (CDC art. 52, II).
  const pct = (v: number) => (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rateLabel = (n: number) => {
    const monthly = effectiveMonthlyRate(semJurosTotal, cardTotalFor(n) / n, n);
    return `${pct(monthly)}% ao mês, ${pct(annualRate(monthly))}% ao ano`;
  };

  // Cupom aplicado no carrinho: revalida com o mesmo endpoint do carrinho
  // (e a mesma regra das rotas de pagamento) pra mostrar o desconto real.
  const cartCoupon = cart?.couponCode ?? null;
  useEffect(() => {
    if (!user || !cartCoupon || subtotal <= 0) return;
    let cancelled = false;
    user
      .getIdToken()
      .then(token =>
        fetch('/api/checkout/validate-coupon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ code: cartCoupon, orderCents: subtotal }),
        }),
      )
      .then(async res => {
        if (cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (res.ok) setCouponApplied({ code: cartCoupon, discount: data.discountCents ?? 0 });
        // Limite de tentativas ou falha do servidor não dizem que o cupom caiu.
        else if (res.status === 400 || res.status === 404) setCouponApplied(null);
        else setCouponApplied(c => (c?.code === cartCoupon ? c : null));
      })
      .catch(() => {
        if (!cancelled) setCouponApplied(c => (c?.code === cartCoupon ? c : null));
      });
    return () => {
      cancelled = true;
    };
  }, [user, cartCoupon, subtotal, refreshTick]);

  if (loading || cartLoading) return <CheckoutSkeleton />;
  if (pixData) {
    return (
      <PIXModal
        qrCode={pixData.qrCode}
        copyPaste={pixData.copyPaste}
        orderId={pixData.orderId}
        totalCents={pixData.totalCents ?? total}
        expiresAt={pixData.expiresAt}
        // replace: voltar da página do pedido não reabre o checkout vazio.
        onClose={() => router.replace(`/pedidos/${pixData.orderId}`)}
      />
    );
  }

  const itemRows = items.map(item => (
    <div key={item.note ? `${item.sku}::${item.note}` : item.sku} className="flex items-start gap-4">
      {/* Badge de quantidade fora do overflow-hidden da foto: dentro dele
          o canto era cortado e o número sumia. */}
      <div className="relative h-[68px] w-14 shrink-0">
        <div className="bg-paper border border-mist absolute inset-0 overflow-hidden rounded-xl">
          {item.image ? (
            <Image src={item.image} alt={item.productName} fill sizes="56px" className="object-cover" />
          ) : (
            <div className="font-display flex h-full items-center justify-center text-xs text-faint">M</div>
          )}
        </div>
        <span className="tabular-nums absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-bold text-paper ring-2 ring-paper">
          {item.quantity}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 pr-2 text-[13px] leading-snug font-medium text-ink">{item.productName}</p>
        {item.variant?.size && (
          <p className="mt-0.5 text-[11.5px] text-faint">
            {[SIZE_LABEL[item.variant.size] ?? item.variant.size, item.variant.colorName].filter(Boolean).join(' · ')}
          </p>
        )}
        <SwapNote note={item.note} image={item.swapImage} small />
      </div>
      <span className="font-display tabular-nums shrink-0 pt-0.5 text-[0.98rem] text-ink">
        {formatCurrency(item.unitPrice * item.quantity)}
      </span>
    </div>
  ));
  const totalRows = (
    <>
      <div className="flex justify-between text-sm text-mid">
        <span>Subtotal</span>
        <span>{formatCurrency(subtotal)}</span>
      </div>
      {pixDiscount > 0 && payMethod === 'pix' && (
        <div className="flex justify-between text-sm font-medium text-emerald-700">
          <span>Desconto PIX ({pixDiscountPct}%)</span>
          <span>-{formatCurrency(pixDiscount)}</span>
        </div>
      )}
      {couponDiscount > 0 && (
        <div className="flex justify-between text-sm font-medium text-emerald-700">
          <span>Cupom {couponApplied?.code}</span>
          <span>-{formatCurrency(couponDiscount)}</span>
        </div>
      )}
      {payMethod === 'credit' && creditFees > 0 && (
        <div className="flex justify-between text-sm text-mid">
          <span>Juros ({installments}x)</span>
          <span>+{formatCurrency(creditFees)}</span>
        </div>
      )}
      {payMethod === 'credit' && cardFeeCents > 0 && (
        <div className="flex justify-between text-sm text-mid">
          <span>Taxa do cartão</span>
          <span>+{formatCurrency(cardFeeCents)}</span>
        </div>
      )}
      <div className="flex justify-between text-sm">
        <span className="text-faint">Frete</span>
        {shippingLoading ? (
          <span className="animate-pulse text-xs text-faint">calculando…</span>
        ) : selectedShipping ? (
          <span className={selectedShipping.priceCents === 0 ? 'text-xs font-semibold text-emerald-700' : 'text-ink'}>
            {selectedShipping.priceCents === 0 ? 'Grátis' : formatCurrency(selectedShipping.priceCents)}
          </span>
        ) : (
          <span className="text-xs text-faint">a calcular</span>
        )}
      </div>
      {selectedShipping && (
        <div className="flex justify-between text-xs text-faint">
          <span>{selectedShipping.label}</span>
          <span>
            {selectedShipping.whenLabel ??
              (selectedShipping.estimatedDays === 0
                ? 'hoje'
                : `${selectedShipping.estimatedDays} ${selectedShipping.estimatedDays === 1 ? 'dia útil' : 'dias úteis'}`)}
          </span>
        </div>
      )}
    </>
  );

  // Abaixo de lg o resumo lateral some: esta barra mostra o que está sendo
  // comprado (antes, no celular, só se via o total no último passo).
  const mobileSummary = (
    <div className="border border-mist bg-white w-full overflow-hidden rounded-2xl lg:hidden dark:bg-warm">
      <button
        type="button"
        onClick={() => setSummaryOpen(o => !o)}
        aria-expanded={summaryOpen}
        aria-controls="co-mobile-summary"
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-paper/60"
      >
        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          {summaryOpen ? 'Ocultar resumo' : 'Ver resumo'}
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            aria-hidden="true"
            className={`text-faint transition-transform duration-300 motion-reduce:transition-none ${summaryOpen ? 'rotate-180' : ''}`}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
        <span className="tabular-nums text-[13px] text-mid">
          {totalItems} {totalItems === 1 ? 'item' : 'itens'} ·{' '}
          <span className="font-semibold text-ink">
            <Rolling value={total}>{formatCurrency(total)}</Rolling>
          </span>
        </span>
      </button>
      <div
        id="co-mobile-summary"
        inert={!summaryOpen}
        className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${summaryOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
      >
        <div className="overflow-hidden">
          <div className="border-mist flex flex-col gap-4 border-t px-5 pt-1 pb-4">
            <div className="flex flex-col gap-4 pt-4">{itemRows}</div>
            <div className="border-mist tabular-nums flex flex-col gap-2.5 border-t pt-4">
              {totalRows}
              <div className="border-mist flex items-baseline justify-between border-t pt-2.5">
                <span className="text-sm font-bold text-ink">Total</span>
                <span className="font-display tabular-nums text-xl text-ink">
                  <Rolling value={total}>{formatCurrency(total)}</Rolling>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="bg-paper min-h-screen">
      {/* ── Top bar ── */}
      {/* Fica logo abaixo do header (60px): com top-0 sumia atrás dele ao rolar. */}
      <div className="border-mist sticky top-[60px] z-30 border-b bg-paper/90 backdrop-blur-md">
        <div className="container-shop flex h-14 items-center justify-between gap-4">
          {/* Celular: etapa atual + barra de progresso. As 4 etapas com
              rótulo não cabem e só sobravam barras soltas. */}
          <div className="flex w-full items-center justify-between gap-4 sm:hidden">
            <span key={step} className="animate-fade-in text-[13px] font-semibold text-ink">
              {STEP_LABELS[step - 1]}
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <span className="sr-only">Etapa {step} de 3</span>
              <span className="tabular-nums text-[11px] font-semibold text-faint" aria-hidden="true">
                {step}/3
              </span>
              <span className="flex gap-1" aria-hidden="true">
                {[1, 2, 3].map(n => (
                  <span
                    key={n}
                    className={`h-1 w-6 rounded-full transition-colors duration-300 ${n <= step ? 'bg-ink' : 'bg-mist'}`}
                  />
                ))}
              </span>
            </span>
          </div>
          <div className="hidden items-center gap-3 sm:flex">
            <Crumb state="done" label="Carrinho" />
            <CrumbDivider />
            {STEP_LABELS.map((label, i) => {
              const n = i + 1;
              return (
                <Fragment key={label}>
                  <Crumb state={step > n ? 'done' : step === n ? 'active' : 'pending'} label={label} />
                  {n < 3 && <CrumbDivider />}
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>

      <div className="container-shop py-6 sm:py-10">
        <h1 className="font-display mb-5 text-[1.9rem] leading-tight font-normal text-ink sm:mb-7 sm:text-[2.4rem]">
          Finalizar compra
        </h1>
        {openPix && (
          <div
            role="status"
            className="border mb-6 flex animate-fade-in flex-col justify-between gap-3 rounded-2xl border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 sm:flex-row sm:items-center"
          >
            <p className="text-[13.5px] leading-snug">
              Você já tem um PIX aguardando pagamento ({formatCurrency(openPix.totalCents)}). Pague esse pedido para não
              gerar outro.
            </p>
            <Link
              href={`/pedidos/${openPix.id}`}
              className="inline-flex h-11 shrink-0 items-center self-start rounded-full bg-amber-900 px-5 text-[13px] font-semibold text-amber-50 transition-colors hover:bg-amber-800 sm:self-auto"
            >
              Ver PIX do pedido
            </Link>
          </div>
        )}
        {openCard && (
          <div
            role="status"
            className="border mb-6 flex animate-fade-in flex-col justify-between gap-3 rounded-2xl border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 sm:flex-row sm:items-center"
          >
            <div className="text-[13.5px] leading-snug">
              <p>
                Você tem um pagamento no cartão não concluído ({formatCurrency(openCard.totalCents)}). Conclua esse
                pedido ou cancele para não gerar outro.
              </p>
              {cardCancelErr && (
                <p role="alert" className="mt-1.5 text-[12.5px] text-red-700">
                  {cardCancelErr}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3 self-start sm:self-auto">
              <a
                href={openCard.checkoutUrl}
                className="inline-flex h-11 items-center rounded-full bg-amber-900 px-5 text-[13px] font-semibold text-amber-50 transition-colors hover:bg-amber-800"
              >
                Retomar pagamento
              </a>
              <button
                type="button"
                onClick={cancelOpenCard}
                disabled={cardCancelling}
                className="inline-flex min-h-11 items-center px-1 text-[13px] font-medium underline underline-offset-2 hover:text-red-700 disabled:opacity-50"
              >
                <BusyLabel busy={cardCancelling} idle="Cancelar pedido" busyText="Cancelando…" spinner="dark" />
              </button>
            </div>
          </div>
        )}
        <div className="flex flex-col items-start gap-6 lg:grid lg:grid-cols-[1fr_400px] lg:gap-12">
          {/* ── Formulário accordion ── */}
          <form
            onSubmit={submit}
            onKeyDown={onFieldEnter}
            onInput={() => {
              formTouched.current = true;
            }}
            className="flex w-full flex-col gap-3"
          >
            {mobileSummary}

            {priceChanges.length > 0 && (
              <p
                role="status"
                className="border rounded-2xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
              >
                {priceChanges.length === 1 ? (
                  <>
                    O preço de <strong>{priceChanges[0].productName}</strong> mudou de{' '}
                    {formatCurrency(priceChanges[0].from)} para {formatCurrency(priceChanges[0].to)}. O total abaixo já
                    está atualizado.
                  </>
                ) : (
                  <>
                    Alguns preços mudaram desde que você adicionou:{' '}
                    {priceChanges.map(c => `${c.productName} (agora ${formatCurrency(c.to)})`).join(', ')}. O total
                    abaixo já está atualizado.
                  </>
                )}
              </p>
            )}

            {apiError && (
              <div
                ref={apiErrorRef}
                role="alert"
                className="border flex animate-fade-in scroll-mt-36 items-start gap-3 rounded-2xl border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700"
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="mt-px shrink-0 text-red-500"
                >
                  <path
                    fillRule="evenodd"
                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
                {apiError}
              </div>
            )}

            {/* ── Seção 1: Identificação ── */}
            <Section
              num={1}
              label="Identificação"
              open={step === 1}
              done={s1done}
              onEdit={() => goToStep(1)}
              summary={[customer.name.trim(), isGuest ? customer.email.trim() : '', customer.phone]
                .filter(Boolean)
                .join(' · ')}
            >
              <div className="flex flex-col gap-4">
                <div>
                  <Label htmlFor="co-name">Nome completo</Label>
                  <Input
                    id="co-name"
                    value={customer.name}
                    onChange={v => setCustomer(c => ({ ...c, name: v }))}
                    placeholder="Como consta no documento"
                    required
                    hasError={!!shownErrors.name}
                    autoComplete="name"
                    autoCapitalize="words"
                  />
                  <Err id="co-name-err" msg={shownErrors.name} />
                </div>
                {isGuest && (
                  <p className="-mb-1 text-[12px] text-faint">
                    Comprando sem cadastro.{' '}
                    {/* Quem já tem conta entra aqui mesmo: o carrinho vai junto
                        (api/auth/merge-guest) e os dados salvos preenchem o resto. */}
                    <button
                      type="button"
                      onClick={() => requireAuth(() => {}, 'Entre na sua conta. O carrinho vai junto.')}
                      className="relative font-semibold text-clay underline underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:text-ink"
                    >
                      Já tem conta? Entrar
                    </button>
                    {guestSaved && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => {
                            void logout().then(() => router.push('/'));
                          }}
                          className="underline decoration-mist-d underline-offset-4 hover:text-ink"
                        >
                          Não é você? Sair
                        </button>
                      </>
                    )}
                  </p>
                )}
                {isGuest && (
                  <div>
                    <Label htmlFor="co-email">E-mail</Label>
                    <Input
                      id="co-email"
                      value={customer.email}
                      onChange={v => setCustomer(c => ({ ...c, email: v }))}
                      type="email"
                      placeholder="seu@email.com"
                      required
                      hasError={!!shownErrors.email}
                      isValid={EMAIL_RE.test(customer.email.trim())}
                      autoComplete="email"
                      spellCheck={false}
                    />
                    <Err id="co-email-err" msg={shownErrors.email} />
                    {/* Convidado com e-mail errado fica sem comprovante, sem
                        andamento e sem o link de acesso ao pedido. */}
                    {!shownErrors.email && emailSuggestion && (
                      <p className="mt-1.5 text-[12px] text-mid">
                        Você quis dizer{' '}
                        <button
                          type="button"
                          onClick={() => setCustomer(c => ({ ...c, email: emailSuggestion }))}
                          className="font-medium text-clay underline underline-offset-2"
                        >
                          {emailSuggestion}
                        </button>
                        ?
                      </p>
                    )}
                    {!shownErrors.email && (
                      <p className="mt-1.5 text-[11.5px] text-faint">
                        Para o comprovante e o acompanhamento do pedido.
                      </p>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2">
                  <div>
                    <Label htmlFor="co-cpf">CPF</Label>
                    <Input
                      id="co-cpf"
                      value={customer.cpf}
                      onChange={v => {
                        if (!cpfLocked) setCustomer(c => ({ ...c, cpf: maskCpf(v) }));
                      }}
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      readOnly={cpfLocked}
                      mask={maskCpf}
                      required
                      hasError={!!shownErrors.cpf}
                      isValid={isValidCpf(customer.cpf)}
                      autoComplete="off"
                    />
                    <Err id="co-cpf-err" msg={shownErrors.cpf} />
                    {cpfLocked && !shownErrors.cpf && <CpfLockedHint />}
                  </div>
                  <div>
                    <Label htmlFor="co-phone">Celular / WhatsApp</Label>
                    {/* Sem maxLength nos campos com máscara: cortava o valor colado
                        com espaços ou +55 antes da máscara (que já limita). */}
                    <Input
                      id="co-phone"
                      value={customer.phone}
                      onChange={v => setCustomer(c => ({ ...c, phone: maskPhone(phoneDigits(v)) }))}
                      type="tel"
                      placeholder="(47) 99999-0000"
                      mask={phoneMask}
                      enterKeyHint={isGuest ? 'next' : 'go'}
                      required
                      hasError={!!shownErrors.phone}
                      isValid={isValidPhone(customer.phone)}
                      autoComplete="tel-national"
                    />
                    <Err id="co-phone-err" msg={shownErrors.phone} />
                  </div>
                </div>
                {isGuest && (
                  <div>
                    <label className="-my-2 flex cursor-pointer items-start gap-3 py-2 text-[12.5px] leading-relaxed text-mid">
                      <input
                        id="co-terms"
                        type="checkbox"
                        checked={termsOk}
                        onChange={e => setTermsOk(e.target.checked)}
                        aria-invalid={!!shownErrors.terms}
                        aria-describedby={shownErrors.terms ? 'co-terms-err' : undefined}
                        className={`mt-px h-5 w-5 shrink-0 rounded-sm accent-clay ${shownErrors.terms ? 'outline-2 outline-offset-1 outline-red-400' : ''}`}
                      />
                      <span>
                        Li e aceito os{' '}
                        <Link href="/termos" target="_blank" className="text-clay underline underline-offset-2">
                          termos de uso
                        </Link>{' '}
                        e a{' '}
                        <Link href="/privacidade" target="_blank" className="text-clay underline underline-offset-2">
                          política de privacidade
                        </Link>
                        .
                      </span>
                    </label>
                    <Err id="co-terms-err" msg={shownErrors.terms} />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => advanceToStep2()}
                  className="mt-1 h-12 w-full rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-mid active:scale-[0.99]"
                >
                  Continuar para endereço
                </button>
              </div>
            </Section>

            {/* ── Seção 2: Endereço ── */}
            <Section
              num={2}
              label="Endereço de entrega"
              open={step === 2}
              done={s2done}
              onEdit={() => goToStep(2)}
              summary={addr.street ? [streetLine(addr), cityLine(addr)].filter(Boolean).join(' · ') : undefined}
            >
              <div className="flex flex-col gap-4">
                {/* CEP */}
                <div>
                  <Label htmlFor="co-cep">CEP</Label>
                  <div className="relative">
                    <Input
                      id="co-cep"
                      value={addr.cep}
                      onChange={v => {
                        const masked = maskCep(v);
                        setAddr(a => ({ ...a, cep: masked }));
                        setCepMiss('');
                        if (onlyDigits(masked).length === 8) lookupCep(masked);
                      }}
                      inputMode="numeric"
                      placeholder="00000-000"
                      mask={maskCep}
                      required
                      hasError={!!shownErrors.cep}
                      isValid={isValidCep(addr.cep)}
                      autoComplete="postal-code"
                    />
                    {(cepLoading || shippingLoading) && (
                      // spinner-dark: o claro (do botão escuro) sumia no campo branco. Fica
                      // à esquerda do ✓ do CEP válido, sem os dois um sobre o outro.
                      <span
                        className="pointer-events-none absolute top-1/2 right-9 flex -translate-y-1/2"
                        aria-hidden="true"
                      >
                        <span className="spinner-dark" />
                      </span>
                    )}
                  </div>
                  <Err id="co-cep-err" msg={shownErrors.cep} />
                  {!shownErrors.cep && cepMiss && cepMiss === onlyDigits(addr.cep) && (
                    <p role="status" className="mt-1.5 animate-fade-in text-[12px] text-mid">
                      Não achamos esse CEP. Confira os números ou preencha o endereço abaixo.
                    </p>
                  )}
                </div>
                {/* Rua */}
                <div>
                  <Label htmlFor="co-street">Logradouro</Label>
                  <Input
                    id="co-street"
                    value={addr.street}
                    onChange={v => setAddr(a => ({ ...a, street: v }))}
                    placeholder="Rua, Avenida, Travessa…"
                    required
                    hasError={!!shownErrors.street}
                    autoComplete="address-line1"
                    autoCapitalize="words"
                  />
                  <Err id="co-street-err" msg={shownErrors.street} />
                </div>
                {/* Número + Complemento */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="co-number">Número</Label>
                    <Input
                      id="co-number"
                      value={addr.number}
                      onChange={v => setAddr(a => ({ ...a, number: v }))}
                      placeholder="123 ou S/N"
                      required
                      hasError={!!shownErrors.number}
                      autoComplete="off"
                    />
                    <Err id="co-number-err" msg={shownErrors.number} />
                  </div>
                  <div>
                    <Label optional htmlFor="co-complement">
                      Complemento
                    </Label>
                    <Input
                      id="co-complement"
                      value={addr.complement ?? ''}
                      onChange={v => setAddr(a => ({ ...a, complement: v }))}
                      placeholder="Apto, bloco…"
                      autoComplete="address-line3"
                    />
                  </div>
                </div>
                {/* Bairro */}
                <div>
                  <Label htmlFor="co-neighborhood">Bairro</Label>
                  <Input
                    id="co-neighborhood"
                    value={addr.neighborhood}
                    onChange={v => setAddr(a => ({ ...a, neighborhood: v }))}
                    required
                    hasError={!!shownErrors.neighborhood}
                    autoComplete="address-level3"
                    autoCapitalize="words"
                  />
                  <Err id="co-neighborhood-err" msg={shownErrors.neighborhood} />
                </div>
                {/* Cidade + UF */}
                <div className="grid grid-cols-[1fr_96px] gap-3">
                  <div>
                    <Label htmlFor="co-city">Cidade</Label>
                    <Input
                      id="co-city"
                      value={addr.city}
                      onChange={v => setAddr(a => ({ ...a, city: v }))}
                      required
                      hasError={!!shownErrors.city}
                      autoComplete="address-level2"
                      autoCapitalize="words"
                    />
                    <Err id="co-city-err" msg={shownErrors.city} />
                  </div>
                  <div>
                    <Label htmlFor="co-state">UF</Label>
                    <Select
                      triggerId="co-state"
                      name="state"
                      value={addr.state}
                      onChange={v => setAddr(a => ({ ...a, state: v }))}
                      options={[{ value: '', label: '--' }, ...BR_STATES.map(uf => ({ value: uf, label: uf }))]}
                      triggerClassName={`w-full border px-3 py-3 text-sm bg-white dark:bg-warm focus:outline-none focus:ring-2 transition-[border-color,box-shadow] flex items-center justify-between gap-2 rounded-xl cursor-pointer ${shownErrors.state ? 'border-red-400 focus:ring-red-100' : 'border-mist hover:border-ink/20 focus:border-ink/40 focus:ring-ink/5'}`}
                    />
                    <Err id="co-state-err" msg={shownErrors.state} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => advanceToStep3()}
                  className="mt-1 h-12 w-full rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-mid active:scale-[0.99]"
                >
                  Continuar para entrega
                </button>
              </div>
            </Section>

            {/* ── Seção 3: Entrega + Pagamento ── */}
            <Section num={3} label="Entrega e pagamento" open={step === 3} done={false}>
              <div className="flex flex-col gap-6">
                {/* Opções de frete */}
                <div>
                  <p className="mb-3 text-xs font-bold tracking-[0.05em] text-mid uppercase">Opção de entrega</p>
                  {shippingLoading ? (
                    // Mesmo tamanho da lista que vem (três opções, em geral):
                    // antes era uma linha só e o pagamento pulava para baixo.
                    <div
                      role="status"
                      className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
                    >
                      <div className="flex min-h-[76px] items-center gap-3 px-4 text-sm text-faint">
                        <span className="spinner-dark shrink-0" aria-hidden="true" />
                        Calculando opções para o CEP {addr.cep}…
                      </div>
                      {[0, 1].map(i => (
                        <div key={i} aria-hidden="true" className="flex min-h-[76px] items-center gap-4 px-4">
                          <span className="border-mist h-5 w-5 shrink-0 rounded-full border-2" />
                          <span className="flex flex-1 flex-col gap-2">
                            <span className="h-3 w-28 animate-pulse rounded-full bg-mist/70" />
                            <span className="h-2.5 w-20 animate-pulse rounded-full bg-mist/50" />
                          </span>
                          <span className="h-3 w-14 animate-pulse rounded-full bg-mist/70" />
                        </div>
                      ))}
                    </div>
                  ) : shippingError ? (
                    <div className="border flex items-center justify-between rounded-2xl border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-600">
                      {shippingError}
                      <button
                        type="button"
                        onClick={() => {
                          setQuotedCep('');
                          quoteShipping(addr.cep);
                        }}
                        className="ml-3 inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-semibold text-red-700 underline underline-offset-2"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  ) : shippingOptions.length > 0 ? (
                    <div
                      role="radiogroup"
                      aria-label="Opção de entrega"
                      className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
                    >
                      {shippingOptions.map(opt => {
                        const sel = selectedShipping?.carrier === opt.carrier;
                        return (
                          <button
                            key={opt.carrier}
                            type="button"
                            role="radio"
                            aria-checked={sel}
                            onClick={() => setSelShip(opt)}
                            className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:outline-none ${sel ? 'bg-warm' : 'hover:bg-paper'}`}
                          >
                            {/* Radio: o ponto cresce do centro em 150 ms ao escolher (antes
                                só aparecia), igual nas outras escolhas desta etapa. */}
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${sel ? 'border-ink' : 'border-faint-l'}`}
                            >
                              {sel && (
                                <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                              )}
                            </span>
                            {/* Icon */}
                            <span className="shrink-0 text-faint">
                              <CarrierIcon carrier={opt.carrier} />
                            </span>
                            {/* Info */}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13px] font-semibold text-ink">{opt.label}</span>
                                {opt.tag && opt.tag !== 'local' && (
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-[0.06em] whitespace-nowrap uppercase ${TAG[opt.tag]?.cls}`}
                                  >
                                    {TAG[opt.tag]?.label}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-faint">
                                {opt.whenLabel
                                  ? opt.whenLabel
                                  : opt.carrier === 'pickup'
                                    ? 'Pronto para retirar hoje, no horário da loja'
                                    : opt.estimatedDays === 0
                                      ? 'Chega hoje'
                                      : `Recebe ${estimatedDate(opt.estimatedDays)}`}
                              </p>
                            </div>
                            {/* Preço */}
                            <span
                              className={`shrink-0 text-sm font-bold ${opt.priceCents === 0 ? 'text-emerald-700' : 'text-ink'}`}
                            >
                              {opt.priceCents === 0 ? 'Grátis' : formatCurrency(opt.priceCents)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : step === 3 ? (
                    <p className="text-sm text-faint">Nenhuma opção de entrega disponível para o CEP informado.</p>
                  ) : null}
                </div>

                {/* Pagamento */}
                <div>
                  <p className="mb-3 text-xs font-bold tracking-[0.05em] text-mid uppercase">Forma de pagamento</p>
                  <div
                    role="radiogroup"
                    aria-label="Forma de pagamento"
                    className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-warm"
                  >
                    {/* PIX */}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={payMethod === 'pix'}
                      onClick={() => setPayMethod('pix')}
                      className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors ${payMethod === 'pix' ? 'bg-warm' : 'hover:bg-paper'}`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${payMethod === 'pix' ? 'border-ink' : 'border-faint-l'}`}
                      >
                        {payMethod === 'pix' && (
                          <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                        )}
                      </span>
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#32BCAD]/10">
                        <svg aria-hidden="true" viewBox="0 0 512 512" className="h-5 w-5 fill-[#32BCAD]">
                          <path d="M242.4 292.5C247.8 287.1 257.1 287.1 262.5 292.5L339.5 369.5C353.7 383.7 372.6 391.5 392.6 391.5H407.7L310.6 488.6C280.3 518.1 231.1 518.1 200.8 488.6L103.3 391.2H112.6C132.6 391.2 151.5 383.4 165.7 369.2L242.4 292.5zM262.5 218.9C256.1 224.4 247.9 224.5 242.4 218.9L165.7 142.2C151.5 127.1 132.6 120.2 112.6 120.2H103.3L200.7 22.76C231.1-7.586 280.3-7.586 310.6 22.76L407.8 119.9H392.6C372.6 119.9 353.7 127.7 339.5 141.9L262.5 218.9zM112.6 142.7C126.4 142.7 139.1 148.3 149.7 158.1L226.4 234.8C233.6 241.1 243 245.6 252.5 245.6C261.9 245.6 271.3 241.1 278.5 234.8L355.5 157.8C365.3 148.1 378.8 142.5 392.6 142.5H430.3L488.6 200.8C518.9 231.1 518.9 280.3 488.6 310.6L430.3 368.9H392.6C378.8 368.9 365.3 363.3 355.5 353.5L278.5 276.5C264.6 262.6 240.3 262.6 226.4 276.6L149.7 353.2C139.1 363 126.4 368.6 112.6 368.6H80.78L22.76 310.6C-7.586 280.3-7.586 231.1 22.76 200.8L80.78 142.7H112.6z" />
                        </svg>
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-ink">PIX</p>
                          {pixDiscount > 0 ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                              {pixDiscountPct}% de desconto
                            </span>
                          ) : (
                            pixSaves > 0 && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                                Mais barato
                              </span>
                            )
                          )}
                        </div>
                        {pixSaves > 0 ? (
                          <p className="mt-1 text-xs text-mid">
                            <strong className="tabular-nums text-[15px] font-bold text-ink">
                              {formatCurrency(pixTotal)}
                            </strong>{' '}
                            <span className="tabular-nums text-faint line-through">
                              {formatCurrency(cardTotalFor(1))}
                            </span>
                            <span className="mt-0.5 block font-semibold text-emerald-700 dark:text-emerald-400">
                              Você economiza {formatCurrency(pixSaves)} em relação ao cartão
                            </span>
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-faint">
                            {pixDiscount > 0
                              ? `${formatCurrency(pixTotal)} no PIX · você economiza ${formatCurrency(pixDiscount)}`
                              : 'Aprovação na hora'}
                          </p>
                        )}
                        {pixMissing > 0 && (
                          <p className="mt-1 text-[11px] text-faint">
                            Faltam {formatCurrency(pixMissing)} em produtos para ganhar {pixDiscountPct}% de desconto no
                            PIX.
                          </p>
                        )}
                      </div>
                    </button>

                    {/* Restrição da oferta dita às claras (Decreto 7.962/2013, art. 2º, VI):
                        antes o cartão só sumia, sem dizer por quê. */}
                    {!cardAllowed && subtotal > 0 && (
                      <p className="px-4 py-3 text-xs text-faint">
                        Cartão de crédito em pedidos a partir de {formatCurrency(cardMin)}.
                      </p>
                    )}

                    {/* Crédito */}
                    {cardAllowed && (
                      <div className={`transition-colors ${payMethod === 'credit' ? 'bg-warm' : ''}`}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={payMethod === 'credit'}
                          onClick={() => setPayMethod('credit')}
                          className={`flex w-full flex-col px-4 py-4 text-left transition-colors ${payMethod === 'credit' ? '' : 'hover:bg-paper'}`}
                        >
                          <div className="flex w-full items-center gap-4">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${payMethod === 'credit' ? 'border-ink' : 'border-faint-l'}`}
                            >
                              {payMethod === 'credit' && (
                                <span className="h-2.5 w-2.5 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                              )}
                            </span>
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mist">
                              <svg
                                aria-hidden="true"
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="#705A48"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                              >
                                <rect x="1" y="4" width="22" height="16" rx="2" />
                                <line x1="1" y1="10" x2="23" y2="10" />
                              </svg>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                                <p className="text-sm font-bold text-ink">Cartão de crédito</p>
                                <CardBrands />
                              </div>
                              <p className="mt-0.5 text-xs text-faint">
                                {noFeeInstall >= 2
                                  ? `Até ${noFeeInstall}x de ${formatCurrency(Math.round(cardTotalFor(noFeeInstall) / noFeeInstall))} sem juros`
                                  : `Qualquer bandeira · até ${maxInstall}x`}
                              </p>
                            </div>
                          </div>
                        </button>

                        {payMethod === 'credit' && (
                          <div className="flex flex-col gap-4 px-4 pb-5 sm:pl-13">
                            {/* Lembra quanto o PIX economiza, sem tomar a tela. */}
                            {pixSaves > 0 && (
                              <p className="text-[12px] leading-snug text-mid">
                                No PIX sai por{' '}
                                <strong className="tabular-nums font-semibold text-ink">
                                  {formatCurrency(pixTotal)}
                                </strong>{' '}
                                (<span className="tabular-nums">{formatCurrency(pixSaves)}</span> a menos).{' '}
                                <button
                                  type="button"
                                  onClick={() => setPayMethod('pix')}
                                  className="font-semibold text-emerald-700 underline decoration-emerald-700/30 underline-offset-2 transition-colors hover:decoration-emerald-700 dark:text-emerald-400"
                                >
                                  Pagar com PIX
                                </button>
                              </p>
                            )}

                            {/* Parcelas antes do cartão: mudar as parcelas muda o valor
                                do token e refaz o formulário (o cartão digitado se perderia). */}
                            {maxInstall > 1 &&
                              (() => {
                                const feeN = jurosFor(installments);
                                return (
                                  <div>
                                    <p id="installments-label" className="mb-1.5 text-[12px] font-semibold text-mid">
                                      Parcelas
                                    </p>
                                    <div
                                      role="radiogroup"
                                      aria-labelledby="installments-label"
                                      className="grid grid-cols-2 gap-2"
                                    >
                                      {Array.from({ length: maxInstall }, (_, i) => i + 1).map(n => {
                                        const totalN = cardTotalFor(n);
                                        const juros = jurosFor(n) > 0;
                                        const selected = installments === n;
                                        return (
                                          <button
                                            key={n}
                                            type="button"
                                            role="radio"
                                            aria-checked={selected}
                                            onClick={() => setInstall(n)}
                                            className={`border flex min-h-14 flex-col justify-center rounded-xl px-3 py-2 text-left transition-colors ${selected ? 'border-ink bg-warm/70 ring-1 ring-ink' : 'border-mist bg-white hover:border-mist-d hover:bg-warm/40 dark:bg-paper'}`}
                                          >
                                            <span className="tabular-nums text-[14px] leading-tight font-semibold whitespace-nowrap text-ink">
                                              {n}x <span className="hidden font-normal text-mid sm:inline">de </span>
                                              {formatCurrency(Math.round(totalN / n))}
                                            </span>
                                            <span
                                              className={`tabular-nums mt-0.5 text-[11.5px] leading-tight ${juros ? 'text-faint' : 'font-medium text-emerald-700 dark:text-emerald-400'}`}
                                            >
                                              {n === 1
                                                ? 'à vista'
                                                : juros
                                                  ? `total ${formatCurrency(totalN)}`
                                                  : 'sem juros'}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <p className="tabular-nums mt-1.5 text-[11px] leading-relaxed text-faint">
                                      {installments > 1 &&
                                        (feeN > 0 ? (
                                          <>
                                            Total {formatCurrency(creditTotal)} · juros de {formatCurrency(feeN)} (
                                            {rateLabel(installments)}).{' '}
                                          </>
                                        ) : (
                                          <>Total {formatCurrency(creditTotal)}, sem juros. </>
                                        ))}
                                      {cardFeeCents > 0 &&
                                        'No cartão o total inclui a taxa da operadora; no PIX não tem.'}
                                    </p>
                                  </div>
                                );
                              })()}

                            {savedCards.length > 0 && (
                              <div>
                                <p id="saved-cards-label" className="mb-1.5 text-[12px] font-semibold text-mid">
                                  Pagar com
                                </p>
                                <div
                                  role="radiogroup"
                                  aria-labelledby="saved-cards-label"
                                  className="border border-mist bg-white flex flex-col divide-y divide-mist overflow-hidden rounded-2xl dark:bg-paper"
                                >
                                  {[...savedCards.map(c => ({ id: c.id, card: c })), { id: 'new', card: null }].map(
                                    ({ id, card }) => {
                                      const selected = cardChoice === id;
                                      return (
                                        <button
                                          key={id}
                                          type="button"
                                          role="radio"
                                          aria-checked={selected}
                                          onClick={() => setCardChoice(id)}
                                          className={`flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors ${selected ? 'bg-warm/70' : 'hover:bg-warm/40'}`}
                                        >
                                          <span
                                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-ink' : 'border-faint-l'}`}
                                          >
                                            {selected && (
                                              <span className="h-2 w-2 rounded-full bg-ink transition-transform duration-150 ease-(--ease-enter) motion-reduce:transition-none starting:scale-0" />
                                            )}
                                          </span>
                                          {card ? (
                                            <>
                                              <BrandMark brand={card.brand} />
                                              <span className="min-w-0 flex-1">
                                                <span className="tabular-nums block text-[14px] font-semibold text-ink">
                                                  {brandName(card.brand)} •••• {card.lastFour}
                                                </span>
                                                {card.label && (
                                                  <span className="block truncate text-[12px] text-faint">
                                                    {card.label}
                                                  </span>
                                                )}
                                              </span>
                                              {card.isDefault && (
                                                <span className="shrink-0 rounded-full bg-mist/70 px-2 py-0.5 text-[10px] font-semibold text-mid">
                                                  Padrão
                                                </span>
                                              )}
                                            </>
                                          ) : (
                                            <>
                                              <span
                                                aria-hidden="true"
                                                className="border inline-flex h-6 w-9 shrink-0 items-center justify-center rounded-[5px] border-dashed border-mist-d text-[14px] leading-none text-mid"
                                              >
                                                +
                                              </span>
                                              <span className="flex-1 text-[14px] font-semibold text-ink">
                                                Usar outro cartão
                                              </span>
                                            </>
                                          )}
                                        </button>
                                      );
                                    },
                                  )}
                                </div>
                                {savedChosen && (
                                  <p className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
                                    <svg
                                      aria-hidden="true"
                                      width="11"
                                      height="11"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2.2"
                                      strokeLinecap="round"
                                      className="shrink-0"
                                    >
                                      <rect x="3" y="11" width="18" height="11" rx="2" />
                                      <path d="M7 11V7a5 5 0 0110 0v4" />
                                    </svg>
                                    <span>
                                      Cobrado no cartão salvo, sem digitar de novo.{' '}
                                      <Link
                                        href="/conta/cartoes"
                                        className="underline underline-offset-2 hover:text-ink"
                                      >
                                        Gerenciar cartões
                                      </Link>
                                    </span>
                                  </p>
                                )}
                              </div>
                            )}

                            {!savedChosen && cardKey && creditTotal >= 100 && (
                              <div>
                                <p className="mb-1.5 text-[12px] font-semibold text-mid">
                                  {savedCards.length > 0 ? 'Dados do novo cartão' : 'Dados do cartão'}
                                </p>
                                <div className="border border-mist bg-white rounded-2xl p-4 shadow-[0_1px_2px_rgb(0_0_0/0.03)] dark:bg-paper">
                                  <CardFields
                                    ref={cardRef}
                                    publicKey={cardKey}
                                    amountCents={creditTotal}
                                    onReadyChange={setCardCanPay}
                                    onUnavailable={() => setCardKey(null)}
                                  />
                                </div>
                                {!isGuest && (
                                  <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-ink">
                                    <Checkbox
                                      checked={saveCard}
                                      onChange={e => setSaveCard(e.target.checked)}
                                      className="mt-px"
                                    />
                                    <span>
                                      Salvar este cartão para as próximas compras
                                      <span className="mt-0.5 block text-[11px] text-faint">
                                        Guardado com criptografia; a Mikma não vê o número do cartão. Você remove quando
                                        quiser em Minha conta.
                                      </span>
                                    </span>
                                  </label>
                                )}
                                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
                                  <svg
                                    aria-hidden="true"
                                    width="11"
                                    height="11"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    className="shrink-0"
                                  >
                                    <rect x="3" y="11" width="18" height="11" rx="2" />
                                    <path d="M7 11V7a5 5 0 0110 0v4" />
                                  </svg>
                                  Pagamento seguro e criptografado. Os dados do cartão não passam pela Mikma.
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Resumo de valores (mobile repetition) */}
                <div className="border border-mist bg-white rounded-2xl p-4 lg:hidden dark:bg-warm">
                  <div className="tabular-nums flex flex-col gap-2 text-sm">
                    {/* O que está sendo pago, logo acima do botão: antes só havia os valores. */}
                    <ul className="border-mist mb-1 flex flex-col gap-1.5 border-b pb-3" aria-label="Itens do pedido">
                      {items.map(item => (
                        <li
                          key={item.note ? `${item.sku}::${item.note}` : item.sku}
                          className="flex justify-between gap-3 text-[13px]"
                        >
                          <span className="min-w-0 text-ink">
                            <span className="block truncate">
                              <span className="tabular-nums text-faint">{item.quantity}×</span> {item.productName}
                            </span>
                            {item.variant?.size && (
                              <span className="block text-[12px] text-faint">
                                {SIZE_LABEL[item.variant.size] ?? item.variant.size}
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums shrink-0 text-mid">
                            {formatCurrency(item.unitPrice * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex justify-between text-mid">
                      <span>Subtotal</span>
                      <span>{formatCurrency(subtotal)}</span>
                    </div>
                    {pixDiscount > 0 && payMethod === 'pix' && (
                      <div className="flex justify-between font-medium text-emerald-700">
                        <span>Desconto PIX ({pixDiscountPct}%)</span>
                        <span>-{formatCurrency(pixDiscount)}</span>
                      </div>
                    )}
                    {couponDiscount > 0 && (
                      <div className="flex justify-between font-medium text-emerald-700">
                        <span>Cupom {couponApplied?.code}</span>
                        <span>-{formatCurrency(couponDiscount)}</span>
                      </div>
                    )}
                    {payMethod === 'credit' && creditFees > 0 && (
                      <div className="flex justify-between text-mid">
                        <span>Juros ({installments}x)</span>
                        <span>+{formatCurrency(creditFees)}</span>
                      </div>
                    )}
                    {payMethod === 'credit' && cardFeeCents > 0 && (
                      <div className="flex justify-between text-mid">
                        <span>Taxa do cartão</span>
                        <span>+{formatCurrency(cardFeeCents)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-mid">
                      <span>Frete</span>
                      <span className={selectedShipping?.priceCents === 0 ? 'font-semibold text-emerald-700' : ''}>
                        {selectedShipping
                          ? selectedShipping.priceCents === 0
                            ? 'Grátis'
                            : formatCurrency(selectedShipping.priceCents)
                          : '-'}
                      </span>
                    </div>
                    <div className="border-mist mt-1 flex justify-between border-t pt-2 font-bold text-ink">
                      <span>Total</span>
                      <span>
                        <Rolling value={total}>{formatCurrency(total)}</Rolling>
                      </span>
                    </div>
                    {payMethod === 'credit' && installments > 1 && (
                      <p className="text-right text-[11px] text-faint">
                        {installments}x de {formatCurrency(installVal)}
                      </p>
                    )}
                  </div>
                </div>

                {/* CTA, Trust signals adjacent */}
                <div className="flex flex-col gap-3">
                  {/* Trust inline, 18% higher completion rate (Baymard) */}
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-faint">
                    <span>PIX confirmado em segundos</span>
                    <span>Envio com rastreio</span>
                    <WhatsAppInline
                      label="Precisa de ajuda?"
                      className="text-[11px] text-faint"
                      message="Olá! Estou finalizando uma compra no site da Mikma e preciso de ajuda."
                    />
                  </div>

                  {pausedNotice && (
                    <div role="status" className="border border-mist rounded-2xl bg-warm/60 px-4 py-3.5">
                      <p className="text-[13px] font-semibold text-ink">Compras pausadas no momento</p>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-mid">{pausedNotice}</p>
                    </div>
                  )}
                  <ReservedUnitsNotice units={totalItems} limit={unitLimit} />
                  <button
                    type="submit"
                    disabled={
                      !!pausedNotice ||
                      (unitLimit > 0 && totalItems > unitLimit) ||
                      submitting ||
                      !selectedShipping ||
                      (payMethod === 'credit' && !savedChosen && !!cardKey && !cardCanPay)
                    }
                    aria-busy={submitting || undefined}
                    className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-ink text-[15px] font-bold tracking-[0.03em] text-paper transition-[background-color,opacity,transform] duration-200 hover:bg-mid active:scale-[0.99] ${submitting ? 'cursor-wait' : 'disabled:cursor-not-allowed disabled:opacity-50'}`}
                  >
                    {submitting ? (
                      <>
                        <span className="spinner mr-1" />
                        {payMethod === 'credit'
                          ? cardKey || savedChosen
                            ? 'Processando pagamento…'
                            : 'Redirecionando…'
                          : 'Gerando PIX…'}
                      </>
                    ) : selectedShipping ? (
                      payMethod === 'credit' && !savedChosen && cardKey && !cardCanPay ? (
                        'Preencha os dados do cartão'
                      ) : payMethod === 'credit' ? (
                        <>
                          <svg
                            aria-hidden="true"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            className="opacity-80"
                          >
                            <rect x="1" y="4" width="22" height="16" rx="2" />
                            <line x1="1" y1="10" x2="23" y2="10" />
                          </svg>
                          Pagar {formatCurrency(total)} com cartão
                        </>
                      ) : (
                        <>
                          <svg
                            aria-hidden="true"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            className="opacity-80"
                          >
                            <rect x="3" y="11" width="18" height="11" rx="2" />
                            <path d="M7 11V7a5 5 0 0110 0v4" />
                          </svg>
                          Pagar {formatCurrency(total)} com PIX
                        </>
                      )
                    ) : (
                      'Selecione a entrega para continuar'
                    )}
                  </button>
                </div>
              </div>
            </Section>
          </form>

          {/* ── Order summary sticky ── */}
          <div className="hidden w-full lg:sticky lg:top-[72px] lg:block">
            <div className="bg-white border border-mist overflow-hidden rounded-2xl dark:bg-warm">
              {/* Header */}
              <div className="border-mist flex items-center justify-between border-b px-5 py-4">
                <h2 className="font-sans text-[10px] font-bold tracking-[0.2em] text-faint uppercase">Seu pedido</h2>
                <span className="text-xs text-faint">
                  {totalItems} {totalItems === 1 ? 'item' : 'itens'}
                </span>
              </div>

              {/* Items */}
              <div className="flex flex-col gap-4 px-5 py-4">{itemRows}</div>

              {/* Totais */}
              <div className="border-mist tabular-nums flex flex-col gap-2.5 border-t px-5 py-4">{totalRows}</div>

              {/* Total */}
              <div className="border-mist flex items-center justify-between border-t px-5 py-4">
                <span className="text-sm font-bold text-ink">Total</span>
                <div className="text-right">
                  <span className="font-display text-2xl text-ink">
                    <Rolling value={total}>{formatCurrency(total)}</Rolling>
                  </span>
                  <p className="text-[10px] text-faint">
                    {payMethod === 'credit' && installments > 1
                      ? `${installments}x de ${formatCurrency(installVal)}`
                      : payMethod === 'pix'
                        ? 'à vista no PIX'
                        : 'em 1x no cartão'}
                  </p>
                </div>
              </div>

              {/* Info objetiva, prazo e política */}
              <div className="border-mist flex flex-col gap-2 border-t px-5 pt-4 pb-5">
                <div className="flex items-center gap-2 text-[11px] text-faint">
                  <svg
                    aria-hidden="true"
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className="shrink-0"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Troca e devolução em até 7 dias
                </div>
                <div className="flex items-center gap-2 text-[11px] text-faint">
                  <svg
                    aria-hidden="true"
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className="shrink-0"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  PIX confirmado em segundos
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const STEP_LABELS = ['Identificação', 'Endereço', 'Entrega e pagamento'] as const;

function Crumb({ state, label }: { state: 'done' | 'active' | 'pending'; label: string }) {
  return (
    <span
      aria-current={state === 'active' ? 'step' : undefined}
      className={`flex shrink-0 items-center gap-1.5 transition-opacity duration-200 ${state === 'pending' ? 'opacity-40' : ''}`}
    >
      {state === 'done' && (
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-emerald-700"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      <span
        className={`text-xs font-semibold transition-colors duration-200 ${state === 'active' ? 'text-ink' : 'text-faint'}`}
      >
        {label}
      </span>
    </span>
  );
}
function CrumbDivider() {
  return <span className="shrink-0 text-xs text-mist">/</span>;
}
