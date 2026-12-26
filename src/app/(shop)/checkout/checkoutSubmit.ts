import { doc, setDoc } from 'firebase/firestore';

import { cardFieldsErrorMessage } from '@/components/checkout/CardFields';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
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
}: CheckoutState & PaymentState & ShippingQuote & CheckoutSteps & CheckoutTotals) {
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
        // Já está no perfil do convidado: a cópia desta aba não é mais precisa.
        clearGuestDraft();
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

  return { submit, payCardOnSite, payOnSite };
}

export type CheckoutSubmit = ReturnType<typeof useCheckoutSubmit>;
