import { doc, setDoc } from 'firebase/firestore';
import { useEffect, useRef } from 'react';

import { cardFieldsErrorMessage } from '@/components/checkout/CardFields';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useLostPayment } from '@/lib/hooks/useLostPayment';
import { saveMyPii } from '@/lib/platform/pii.client';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { onlyDigits } from '@/lib/shared/masks';

import { clearGuestDraft } from './checkoutHelpers';
import type { CheckoutState } from './checkoutState';
import type { CheckoutSteps } from './checkoutSteps';
import type { CheckoutTotals } from './checkoutTotals';
import type { PaymentState } from './paymentState';
import type { ShippingQuote } from './shippingQuote';

const OFFLINE = 'Sem internet no momento. Seus dados continuam aqui: toque em Pagar quando a conexão voltar.';
const PIX_FAIL = 'Não conseguimos gerar o PIX agora. Seus dados continuam aqui: toque em Pagar de novo.';
const PAY_FAIL = 'Não conseguimos concluir o pagamento agora. Seus dados continuam aqui: tente de novo.';

const NO_ANSWER =
  'A resposta do pagamento não chegou. Se ele foi aprovado, esta tela abre o seu pedido sozinha. Se não abrir, toque em Pagar de novo: a mesma compra não é cobrada duas vezes.';

/**
 * Gravação no Firestore só termina quando o servidor confirma: se a conexão
 * cai no meio, desiste ao ficar sem internet (a gravação segue na fila e
 * vale na próxima tentativa) em vez de prender o botão.
 */
function untilOffline<T>(p: Promise<T>): Promise<T> {
  let off = () => {};
  const offline = new Promise<never>((_, reject) => {
    off = () => reject(new Error('network request failed'));
    window.addEventListener('offline', off, { once: true });
  });
  return Promise.race([p, offline]).finally(() => window.removeEventListener('offline', off));
}

// Gerar o pedido: PIX, cartão no site ou página de pagamento.
export function useCheckoutSubmit({
  user,
  isGuest,
  termsOk,
  router,
  cart,
  setS1Done,
  setS2Done,
  addr,
  customer,
  setApiErr,
  submittingRef,
  setSub,
  setRefreshTick,
  pausedNotice,
  setPixData,
  pixShownRef,
  payMethod,
  installments,
  cardKey,
  setCardKey,
  cardCanPay,
  cardRef,
  setSavedCards,
  setCardChoice,
  saveCard,
  selectedShipping,
  quoteShipping,
  validateStep1,
  validateStep2,
  goToStep,
  pixDiscount,
  savedChosen,
  creditTotal,
  total,
}: CheckoutState & PaymentState & ShippingQuote & CheckoutSteps & CheckoutTotals) {
  // Total novo que o servidor avisou, para a mesma tela: o toque seguinte vai
  // com ele, mesmo que o resumo não tenha conseguido se atualizar.
  const toldRef = useRef<{ shown: number; total: number } | null>(null);
  const expectedTotal = () => (toldRef.current?.shown === total ? toldRef.current.total : total);

  // Id do toque em Pagar que ficou sem resposta: o próximo vai com o mesmo.
  const attemptRef = useRef<string | null>(null);
  const watchLost = useLostPayment(user?.uid, orderId => router.replace(`/pedidos/${orderId}?pago=1`));
  // O navegador guarda a tela ao sair dela: sem soltar tudo, voltar depois de
  // pagar mostrava a compra antiga em "Processando pagamento…".
  useEffect(
    () => () => {
      pixShownRef.current = false;
      attemptRef.current = null;
      setSub(false);
    },
    [pixShownRef, setSub],
  );

  /** Valor do servidor diferente do da tela: guarda e atualiza o resumo. */
  function amountChanged(serverTotal?: number) {
    if (serverTotal) toldRef.current = { shown: total, total: serverTotal };
    setRefreshTick(t => t + 1);
    void quoteShipping(addr.cep, { force: true, keep: selectedShipping?.carrier });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || pausedNotice || !selectedShipping || !user || !cart) return;
    // Revalida tudo antes de pagar: dá para reabrir uma etapa já concluída,
    // mexer nela e pular para o pagamento pelo cabeçalho de outra etapa.
    if (!validateStep1()) {
      setS1Done(false);
      goToStep(1);
      // De novo, com a etapa aberta: o foco fica no campo, e não no título.
      validateStep1();
      return;
    }
    if (!validateStep2()) {
      setS2Done(false);
      goToStep(2);
      validateStep2();
      return;
    }
    // Sem internet a gravação dos dados esperava a conexão voltar e o botão
    // ficava em "Gerando PIX…" sem fim. Avisa e deixa tudo preenchido.
    if (!navigator.onLine) {
      setApiErr(OFFLINE);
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
        // Já está no perfil do convidado: a cópia desta aba não é mais precisa.
        clearGuestDraft();
      }
      await untilOffline(setDoc(doc(db, 'users', user.uid), { address: addr, name: customer.name }, { merge: true }));
      // O pagamento lê o CPF e o telefone do perfil: grava antes de cobrar.
      await saveMyPii(user, { cpf: onlyDigits(customer.cpf), phone: onlyDigits(customer.phone) });

      if (payMethod === 'pix') {
        const res = await fetch('/api/payment/create-pix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            address: addr,
            shipping: selectedShipping,
            pixDiscount,
            expectedTotalCents: expectedTotal(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.code === 'AMOUNT_CHANGED') amountChanged(data.totalCents);
        // A mesma compra no cartão espera o banco: o pedido explica e deixa cancelar.
        if (data.code === 'CARD_PENDING') {
          router.replace(`/pedidos/${data.orderId}`);
          return;
        }
        if (!res.ok) throw new Error(data.error ?? PIX_FAIL);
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
          body: JSON.stringify({
            address: addr,
            shipping: selectedShipping,
            installments,
            expectedTotalCents: expectedTotal(),
          }),
        });
        const d = await res.json().catch(() => ({}));
        if (d.code === 'AMOUNT_CHANGED') amountChanged(d.totalCents);
        if (!res.ok) throw new Error(d.error ?? PAY_FAIL);
        // Fica "enviando" até a página do pagamento abrir: antes o botão
        // voltava a ficar clicável durante o redirecionamento e um segundo
        // clique criava outro pedido.
        window.location.assign(d.checkoutUrl);
        return;
      }
      setSub(false);
    } catch (err: unknown) {
      const noAnswer = err instanceof Error && err.message === NO_ANSWER;
      setApiErr(navigator.onLine || noAnswer ? userMessage(err, PAY_FAIL) : OFFLINE);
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
    const attemptId = (attemptRef.current ??= crypto.randomUUID());
    // Aprovado, o carrinho esvazia antes de a resposta chegar: a tela espera o
    // pedido em vez de voltar para o carrinho vazio.
    pixShownRef.current = true;
    const res = await fetch('/api/payment/create-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        address: addr,
        shipping: selectedShipping,
        installments,
        ...card,
        attemptId,
        expectedTotalCents: creditTotal,
        customer: {
          name: customer.name.trim(),
          taxId: onlyDigits(customer.cpf),
          cellphone: onlyDigits(customer.phone),
        },
      }),
    }).catch(() => {
      watchLost(attemptId);
      throw new Error(NO_ANSWER);
    });
    // Erro antes de procurar o pedido (sessão, limite, servidor): a cobrança do
    // toque anterior continua sem resposta, e a tela segue esperando.
    const d = await res.json().catch(() => ({}));
    const unknown = res.status >= 500 && !d.code;
    // UNAVAILABLE desfaz o pedido; loja pausada responde antes de procurá-lo.
    const looked = res.status < 500 || d.code === 'UNAVAILABLE';
    if (looked && ![401, 403, 429].includes(res.status)) {
      attemptRef.current = null;
      watchLost(null);
      if (!res.ok) pixShownRef.current = false;
    }
    // O servidor caiu no meio: a cobrança pode ter entrado.
    if (unknown) {
      watchLost(attemptId);
      throw new Error(NO_ANSWER);
    }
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
      router.replace(d.status === 'paid' ? `/pedidos/${d.orderId}?pago=1` : `/pedidos/${d.orderId}`);
      return;
    }
    // Conta sem cartão no site (ou chave errada): volta para a página da AbacatePay.
    if (d.code === 'UNAVAILABLE') setCardKey(null);
    // Valor do servidor diferente do da tela: sem atualizar a tela, cada
    // nova tentativa ia com o mesmo total errado e voltava com o mesmo erro.
    if (d.code === 'AMOUNT_CHANGED') amountChanged();
    throw new Error(d.error ?? PAY_FAIL);
  }

  return { submit, payCardOnSite, payOnSite };
}

export type CheckoutSubmit = ReturnType<typeof useCheckoutSubmit>;
