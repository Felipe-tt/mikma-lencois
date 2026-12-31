import { useRouter } from 'next/navigation';
import { useState, useCallback, useRef } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import type { PriceChange } from '@/lib/cart/cartPrices';
import type { CepNote, CepPlace } from '@/lib/shipping/addressForCep';
import { suggestEmailFix } from '@/lib/validation/emailTypo';
import type { Cart, Address } from '@/types';

import type { CustomerData } from './checkoutHelpers';

// Comprador, carrinho, etapa, endereço, dados e o estado do envio do checkout.
export function useCheckoutState() {
  // Aceita o convidado ("comprar sem cadastro"): ele informa o e-mail e
  // aceita os termos aqui, na identificação.
  const { buyer: user, isGuest, loading, logout } = useAuth();
  const { requireAuth } = useAuthModal();
  const [termsOk, setTermsOk] = useState(false);
  // Convidado que já comprou neste aparelho: o formulário vem preenchido com
  // os dados dele, e só aí cabe o "Não é você? Sair". Para quem nunca se
  // identificou, sair só jogava fora o carrinho.
  const [guestSaved, setGuestSaved] = useState(false);
  const formTouchedRef = useRef(false);
  // CPF travado depois da primeira compra paga (lib/orders/cpfLock.ts).
  const [cpfLocked, setCpfLocked] = useState(false);
  const router = useRouter();

  const [cart, setCart] = useState<Cart | null>(null);
  // Preço que mudou desde que o item entrou no carrinho (já atualizado nele).
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number } | null>(null);
  // Cupom do carrinho que deixou de valer e por quê (o desconto sumia calado).
  const [couponDropped, setCouponDropped] = useState<{ code: string; reason: string } | null>(null);
  const beginCheckoutTrackedRef = useRef(false);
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
  // O que faltou na busca deste CEP (aviso logo abaixo do campo).
  const [cepNote, setCepNote] = useState<{ cep: string; kind: CepNote } | null>(null);
  // De onde é o CEP procurado (cepStateError).
  const [cepPlace, setCepPlace] = useState<CepPlace | null>(null);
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
  return {
    user,
    isGuest,
    loading,
    logout,
    requireAuth,
    termsOk,
    setTermsOk,
    guestSaved,
    setGuestSaved,
    formTouchedRef,
    cpfLocked,
    setCpfLocked,
    router,
    cart,
    setCart,
    priceChanges,
    setPriceChanges,
    couponApplied,
    setCouponApplied,
    couponDropped,
    setCouponDropped,
    beginCheckoutTrackedRef,
    cartLoading,
    setCL,
    step,
    setStep,
    s1done,
    setS1Done,
    s2done,
    setS2Done,
    summaryOpen,
    setSummaryOpen,
    addr,
    setAddr,
    customer,
    setCustomer,
    emailSuggestion,
    cepLoading,
    setCepL,
    cepNote,
    setCepNote,
    cepPlace,
    setCepPlace,
    errors,
    setErrors,
    apiError,
    setApiErr,
    submitting,
    setSubmitting,
    submittingRef,
    setSub,
    refreshTick,
    setRefreshTick,
    pausedNotice,
    setPausedNotice,
    unitLimit,
    setUnitLimit,
  };
}

export type CheckoutState = ReturnType<typeof useCheckoutState>;
