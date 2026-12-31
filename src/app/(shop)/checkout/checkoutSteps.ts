import { doc, setDoc, collection, query, where, getDocs, orderBy, limit } from 'firebase/firestore';
import { useEffect, useRef } from 'react';

import { db } from '@/lib/firebase/db';
import { findPendingPayments } from '@/lib/orders/pendingPayment';
import { saveMyPii } from '@/lib/platform/pii.client';
import { onlyDigits, isValidCpf, isValidPhone, isValidCep } from '@/lib/shared/masks';
import { addressForCep, cepNote, cepStateError, type CepAnswer } from '@/lib/shipping/addressForCep';
import { fetchViaCep } from '@/lib/shipping/viaCep';
import type { Order } from '@/types';

import { EMAIL_RE } from './checkoutHelpers';
import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';
import type { ShippingQuote } from './shippingQuote';

// CEP, validação dos campos e passagem entre as etapas.
export function useCheckoutSteps({
  user,
  isGuest,
  termsOk,
  step,
  setStep,
  setS1Done,
  setS2Done,
  addr,
  setAddr,
  customer,
  setCepL,
  setCepNote,
  cepPlace,
  setCepPlace,
  errors,
  setErrors,
  setOpenPix,
  setOpenCard,
  pendingTick,
  quoteShipping,
}: CheckoutState & PaymentState & ShippingQuote) {
  // CEP no campo agora, e o CEP de que é o endereço preenchido.
  const cepRef = useRef('');
  const addressCepRef = useRef('');
  /** Campo do CEP: guarda de qual CEP é o endereço da tela antes de ele mudar. */
  function changeCep(masked: string) {
    const before = onlyDigits(addr.cep);
    if (before.length === 8 && addr.street.trim() && !addressCepRef.current) addressCepRef.current = before;
    cepRef.current = onlyDigits(masked);
    setAddr(a => ({ ...a, cep: masked }));
    setCepNote(null);
    if (cepRef.current.length === 8) lookupCep(masked);
  }
  async function lookupCep(raw: string) {
    const c = onlyDigits(raw);
    if (c.length !== 8) return;
    setCepL(true);
    try {
      // ViaCEP fora do ar ou sem internet: a pessoa preenche o endereço à mão.
      const answer: CepAnswer = await fetchViaCep(c).then(
        d => d ?? 'miss',
        () => 'offline' as const,
      );
      // Só aplica se o CEP no campo ainda é este: a resposta de um CEP
      // digitado antes não sobrescreve o endereço do atual.
      if (cepRef.current !== c) return;
      const moved = !!addressCepRef.current && addressCepRef.current !== c;
      const found = typeof answer === 'object';
      setCepPlace(found ? { cep: c, city: answer.city, state: answer.state } : null);
      setAddr(a => addressForCep(a, answer, moved));
      const kind = cepNote(answer);
      setCepNote(kind && { cep: c, kind });
      if (found || moved) addressCepRef.current = c;
      // Rua achada: o foco segue para o número, que é o que falta, se a
      // pessoa ainda está no CEP (não puxa quem já foi para outro campo).
      if (found && answer.street) {
        requestAnimationFrame(() => {
          const num = document.getElementById('co-number') as HTMLInputElement | null;
          if (num && !num.value && document.activeElement?.id === 'co-cep') num.focus();
        });
      }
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
        return isValidCep(addr.cep) ? cepStateError(cepPlace, addr) : 'Confira o CEP (8 dígitos)';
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
  }, [user, pendingTick, setOpenCard, setOpenPix]);

  return {
    changeCep,
    fieldError,
    shownErrors,
    runValidation,
    validateStep1,
    validateStep2,
    goToStep,
    saveProgress,
    advanceToStep2,
    onFieldEnter,
    advanceToStep3,
  };
}

export type CheckoutSteps = ReturnType<typeof useCheckoutSteps>;
