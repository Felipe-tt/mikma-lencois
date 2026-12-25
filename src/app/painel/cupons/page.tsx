'use client';

import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { PanelSkeleton } from '@/components/panel/PanelSkeleton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconCoupons } from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { couponValueToSave, parseCouponAmount } from '@/lib/payments/couponAmount';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

import { CouponCard, CouponForm, type Coupon, type FormState } from './CouponParts';

/** perCustomer 0 = sem limite por cliente. Novo cupom: 1 uso por cliente. */
const EMPTY: FormState = {
  code: '',
  type: 'percent',
  value: '10',
  minOrderReais: '',
  maxUses: '100',
  expiresAt: '',
  perCustomer: 1,
  firstPurchaseOnly: false,
};

/** Hoje em Brasília, no formato do campo de data (AAAA-MM-DD). */
const todayInBrasilia = () => new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

export default function CouponsPage() {
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Confirmação depois de criar: antes o formulário só fechava, sem dizer nada.
  const [notice, setNotice] = useState('');

  useEffect(() => {
    return onSnapshot(
      collection(db, 'coupons'),
      snap => {
        setCoupons(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Coupon));
        setLoadError(false);
      },
      err => {
        console.error('[painel/cupons] onSnapshot:', err);
        setLoadError(true);
        setCoupons([]);
      },
    );
  }, []);

  const handleCreate = async () => {
    if (saving) return;
    const code = form.code.toUpperCase().trim();
    if (!code) {
      setError('Digite o código do cupom.');
      return;
    }
    // O código vira o ID do documento: "/" ou espaço quebravam o caminho.
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
      setError('Use só letras, números, - ou _ (de 3 a 30).');
      return;
    }
    // Vazio conta como 0 (pedido mínimo vazio = sem mínimo).
    // Vírgula ou ponto: "10,5" vale 10,5 (no campo numérico virava 105).
    const value = parseCouponAmount(form.value);
    const minOrderValue = form.minOrderReais.trim() ? parseCouponAmount(form.minOrderReais) : 0;
    const maxUses = Number(form.maxUses);
    if (Number.isNaN(value) && form.value.trim()) {
      setError('Não deu para entender o desconto. Escreva só o número, como 10 ou 10,5.');
      return;
    }
    if (!(value > 0)) {
      setError('Digite um valor de desconto maior que zero.');
      return;
    }
    if (form.type === 'percent' && value > 100) {
      setError('A porcentagem vai até 100%.');
      return;
    }
    if (!(minOrderValue >= 0) || !Number.isInteger(maxUses) || maxUses < 1) {
      setError('Confira o pedido mínimo e o limite de usos.');
      return;
    }
    // Data já passada criava um cupom que nasce vencido.
    if (form.expiresAt && form.expiresAt < todayInBrasilia()) {
      setError('A data de validade já passou.');
      return;
    }
    if (form.type === 'fixed' && minOrderValue > 0 && value > minOrderValue) {
      setError('O desconto não pode ser maior que o pedido mínimo.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      // IMPORTANTE: o código do cupom precisa ser o ID do documento, é
      // assim que /api/checkout/validate-coupon e as rotas de pagamento
      // (create-checkout, create-pix) procuram o cupom. Antes isso usava
      // addDoc (ID aleatório, código só como campo), e por isso nenhum
      // cupom criado pelo painel era encontrado na hora de aplicar.
      const ref = doc(db, 'coupons', code);
      const existing = await getDoc(ref);
      if (existing.exists()) {
        setError(`Já existe um cupom com o código ${code}.`);
        setSaving(false);
        return;
      }
      await setDoc(ref, {
        // Valor fixo é guardado em centavos (é assim que o cálculo lê, ver
        // lib/payments/orderPricing). Antes ia em reais: "R$ 20 off" dava R$ 0,20.
        code,
        type: form.type,
        value: couponValueToSave(value, form.type),
        minOrderCents: Math.round(minOrderValue * 100),
        maxUses,
        usedCount: 0,
        active: true,
        maxUsesPerCustomer: form.perCustomer > 0 ? form.perCustomer : null,
        firstPurchaseOnly: form.firstPurchaseOnly,
        // Vale até o fim do dia escolhido no horário de Brasília (só a data
        // virava meia-noite UTC, e o cupom parava às 21h da véspera).
        expiresAt: form.expiresAt ? `${form.expiresAt}T23:59:59-03:00` : null,
        createdAt: serverTimestamp(),
      });
      setForm(EMPTY);
      setShowForm(false);
      setNotice(`Cupom ${code} criado. Já vale na loja.`);
    } catch {
      setError('Erro ao criar cupom. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  // Cada toque responde com uma frase: antes a pílula só trocava de cor e
  // não dava para saber se o cupom tinha parado de valer.
  const toggleActive = (id: string, active: boolean) => {
    setError('');
    setNotice('');
    updateDoc(doc(db, 'coupons', id), { active: !active })
      .then(() =>
        setNotice(
          active
            ? `Cupom ${id} pausado. Ninguém consegue usar até você reativar.`
            : `Cupom ${id} reativado. Já vale na loja.`,
        ),
      )
      .catch(() => setError('Não foi possível alterar o cupom. Tente de novo.'));
  };
  const remove = async (id: string) => {
    const { confirmed } = await confirmDialog({
      message: 'Apagar este cupom?',
      detail: 'Os clientes não poderão mais usá-lo. Esta ação não tem como desfazer.',
      confirmLabel: 'Apagar cupom',
      variant: 'danger',
    });
    if (!confirmed) return;
    setError('');
    setNotice('');
    deleteDoc(doc(db, 'coupons', id))
      .then(() => setNotice(`Cupom ${id} apagado.`))
      .catch(() => setError('Não foi possível apagar o cupom. Tente de novo.'));
  };

  const discountLabel = (c: Coupon) =>
    c.type === 'percent' ? `${c.value.toLocaleString('pt-BR')}% de desconto` : `${formatCurrency(c.value)} de desconto`;

  return (
    <div className="mx-auto max-w-6xl">
      {/* No celular o botão desce para a própria linha: ao lado do título
          "+ CRIAR CUPOM" quebrava em duas linhas. */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-normal text-ink">Cupons de desconto</h1>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
            Crie códigos para seus clientes usarem na hora de comprar.
          </p>
        </div>
        <button
          onClick={() => {
            setShowForm(s => !s);
            setError('');
            setNotice('');
          }}
          aria-expanded={showForm}
          className={`border inline-flex h-11 w-full shrink-0 items-center justify-center gap-1.5 px-5 text-[15px] font-semibold whitespace-nowrap transition-colors sm:w-auto sm:text-[13px] ${showForm ? 'border-mist text-mid hover:bg-warm' : 'border-ink bg-ink text-paper hover:bg-ink/80'} rounded-full`}
        >
          {showForm ? (
            'Cancelar'
          ) : (
            <>
              <span aria-hidden="true" className="text-[16px] leading-none">
                +
              </span>{' '}
              Criar cupom
            </>
          )}
        </button>
      </div>

      {notice && !showForm && (
        <div
          role="status"
          className="border mb-4 flex items-center justify-between gap-3 rounded-lg border-emerald-200 bg-emerald-50 py-1 pr-1 pl-4 text-[15px] font-semibold text-emerald-800 motion-safe:animate-fade-down sm:text-[12.5px] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice('')}
            className="min-h-11 shrink-0 rounded-lg px-3 text-[15px] font-medium opacity-75 hover:opacity-100 sm:text-[12px]"
          >
            Fechar
          </button>
        </div>
      )}

      {!showForm && error && (
        <div
          role="alert"
          className="border mb-4 flex items-center gap-1 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-700 sm:text-[12px]"
        >
          <IconAlert size={11} />
          {error}
        </div>
      )}

      {showForm && <CouponForm form={form} setForm={setForm} saving={saving} error={error} onCreate={handleCreate} />}

      {coupons === null ? (
        <PanelSkeleton rows={3} />
      ) : loadError ? (
        <PanelErrorState message="Não foi possível carregar os cupons." />
      ) : coupons.length === 0 ? (
        <div className="panel-card panel-empty">
          <span className="panel-empty-icon">
            <IconCoupons size={20} />
          </span>
          <p className="text-[15px] font-medium text-ink sm:text-[13px]">Nenhum cupom ainda</p>
          <p className="mt-1 text-[13px] text-faint sm:text-[12px]">
            O cliente digita o código na hora de pagar e ganha o desconto.
          </p>
          {!showForm && (
            <button
              type="button"
              onClick={() => {
                setShowForm(true);
                setError('');
              }}
              className="btn-outline mt-4 min-h-11 !rounded-full px-5 text-[15px] sm:text-[12.5px]"
            >
              Criar o primeiro cupom
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {coupons.map(c => (
            <CouponCard
              key={c.id}
              c={c}
              label={discountLabel(c)}
              onToggle={() => toggleActive(c.id, c.active)}
              onRemove={() => remove(c.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
