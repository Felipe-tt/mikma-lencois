import { doc, onSnapshot, getDoc, runTransaction } from 'firebase/firestore';
import { useEffect, useRef } from 'react';

import { readTypedCep } from '@/lib/cart/cartCep';
import { cartProductKey, withCurrentPrices } from '@/lib/cart/cartPrices';
import { readShopProducts } from '@/lib/catalog/shopProducts.client';
import { trackBeginCheckout } from '@/lib/content/analytics';
import { LEGAL_VERSION } from '@/lib/content/legal';
import { db } from '@/lib/firebase/db';
import { WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { fetchMyPii } from '@/lib/platform/pii.client';
import { maskCep, maskCpf, maskPhone, onlyDigits, isValidCpf, isValidPhone, isValidCep } from '@/lib/shared/masks';
import { toAddress } from '@/lib/shipping/address';
import { fetchViaCep } from '@/lib/shipping/viaCep';
import type { Cart, CartItem, Address } from '@/types';

import { addressUntouched, EMAIL_RE, fillBlanks, readGuestDraft } from './checkoutHelpers';
import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';
import type { ShippingQuote } from './shippingQuote';

// Carrega o carrinho, os dados salvos e as regras de preço, e acompanha mudanças.
export function useCheckoutLoad({
  user,
  loading,
  setTermsOk,
  setGuestSaved,
  formTouchedRef,
  setCpfLocked,
  router,
  cart,
  setCart,
  setPriceChanges,
  beginCheckoutTrackedRef,
  setCL,
  setStep,
  setS1Done,
  setS2Done,
  addr,
  setAddr,
  setCepPlace,
  setCustomer,
  setApiErr,
  refreshTick,
  pixShownRef,
  quotedCep,
  setPixThreshold,
  setCardMin,
  setPixDiscountPct,
  setPixRuleLoaded,
  setCardFees,
  quoteShipping,
}: CheckoutState & PaymentState & ShippingQuote) {
  const loadedUidRef = useRef('');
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
      WAIT_FOR_SERVER,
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
        if (!beginCheckoutTrackedRef.current) {
          beginCheckoutTrackedRef.current = true;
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
                setCepPlace({ cep: typed, city: v.city, state: v.state });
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
        const savedAddr: Address | null = norm ? { ...norm, cep: maskCep(norm.cep) } : null;
        // A pessoa já começou a digitar (rede lenta, ou entrou na conta no meio
        // da compra): não sobrescreve nem pula etapa, só completa o que falta.
        // Uma vez por conta: reler não devolve o campo que ela apagou.
        const firstLoad = loadedUidRef.current !== user.uid;
        loadedUidRef.current = user.uid;
        if (formTouchedRef.current) {
          if (!firstLoad) return;
          // O e-mail é o da conta: convidado que entrou pode ter digitado outro.
          setCustomer(c => ({
            ...fillBlanks(c, {
              name: d?.name ?? user.displayName ?? '',
              cpf: pii.cpf ? maskCpf(pii.cpf) : '',
              phone: pii.phone ? maskPhone(pii.phone) : '',
            }),
            email: user.email || c.email,
          }));
          if (savedAddr) setAddr(a => (addressUntouched(a, savedAddr.cep, readTypedCep()) ? savedAddr : a));
          return;
        }
        if (savedAddr) setAddr(savedAddr);
        // Convidado que recarregou a página no meio da compra: o e-mail e o
        // aceite que ele já deu nesta aba (ainda não foram ao servidor).
        const draft = user.isAnonymous ? readGuestDraft() : {};
        const c = {
          name: d?.name ?? user.displayName ?? '',
          cpf: pii.cpf ? maskCpf(pii.cpf) : '',
          phone: pii.phone ? maskPhone(pii.phone) : '',
          // Convidado: o digitado nesta aba (mais novo) ou o que ele deu numa
          // compra anterior (servidor).
          email: user.email || draft.email || (typeof d?.email === 'string' ? d.email : ''),
        };
        // Aceite só vale se for da versão atual dos termos.
        const consentCurrent = d?.lgpdConsent?.version === LEGAL_VERSION || !!draft.terms;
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
  }, [
    user,
    loading,
    router,
    beginCheckoutTrackedRef,
    formTouchedRef,
    pixShownRef,
    setAddr,
    setCepPlace,
    setApiErr,
    setCL,
    setCardFees,
    setCardMin,
    setCart,
    setCpfLocked,
    setCustomer,
    setGuestSaved,
    setPixDiscountPct,
    setPixRuleLoaded,
    setPixThreshold,
    setS1Done,
    setS2Done,
    setStep,
    setTermsOk,
  ]);

  // Carrinho vazio volta para o carrinho: pedir o frete antes só dava erro no servidor.
  const hasItems = !!cart?.items.length;
  useEffect(() => {
    // CEP válido (digitado ou do endereço salvo) dispara a cotação no servidor.

    if (hasItems && isValidCep(addr.cep) && !quotedCep) quoteShipping(addr.cep);
  }, [hasItems, addr.cep, quotedCep, quoteShipping]);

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
  }, [productKey, router, user, refreshTick, setPriceChanges]);

  return { productKey };
}

export type CheckoutLoad = ReturnType<typeof useCheckoutLoad>;
