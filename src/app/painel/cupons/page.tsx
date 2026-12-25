'use client';

import { collection, onSnapshot, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { PainelSkeleton } from '@/components/painel/PainelSkeleton';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { Checkbox } from '@/components/ui/Checkbox';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Field } from '@/components/ui/Field';
import { IconAlert, IconCoupons, IconInfo } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { db } from '@/lib/firebase/db';
import { couponValueToSave, parseCouponAmount, tidyCouponAmount } from '@/lib/payments/couponAmount';
import { couponExpired, couponExpiryDate, type CouponExpiry } from '@/lib/payments/orderPricing';
import { formatKeepingCaret } from '@/lib/shared/maskInput';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

interface Coupon {
  id: string;
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  minOrderCents: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt?: CouponExpiry;
  maxUsesPerCustomer?: number | null;
  firstPurchaseOnly?: boolean;
}
// Os números ficam como texto enquanto a pessoa digita: guardados como
// Number, apagar o campo virava 0 na hora e o "0" voltava para a tela.
interface FormState {
  code: string;
  type: 'percent' | 'fixed';
  value: string;
  minOrderReais: string;
  maxUses: string;
  expiresAt: string;
  perCustomer: number;
  firstPurchaseOnly: boolean;
}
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

      {showForm && (
        <form
          onSubmit={e => {
            e.preventDefault();
            handleCreate();
          }}
          noValidate
          aria-labelledby="cupom-novo-titulo"
          className="bg-paper border border-mist mb-6 rounded-xl p-5 motion-safe:animate-fade-down"
        >
          <h2 id="cupom-novo-titulo" className="mb-4 text-[15px] font-bold text-ink sm:text-[14px]">
            Novo cupom
          </h2>
          {error && (
            <div
              role="alert"
              className="border mb-4 flex items-center gap-1 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-700 sm:text-[12px]"
            >
              <IconAlert size={11} />
              {error}
            </div>
          )}

          <div className="flex flex-col gap-4">
            <Field label="Código do cupom" required hint="É o que o cliente digita na hora de comprar.">
              {p => (
                <input
                  {...p}
                  value={form.code}
                  autoFocus
                  // Código não é palavra: sem corretor trocando "VERAO20" e já em maiúsculas no teclado.
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  maxLength={30}
                  onChange={e => {
                    const code = formatKeepingCaret(
                      e.currentTarget,
                      v => v.toUpperCase(),
                      () => true,
                    );
                    setForm(f => ({ ...f, code }));
                  }}
                  placeholder="Ex: VERAO20, BEMVINDO10"
                  className="panel-input font-mono uppercase placeholder:font-sans placeholder:normal-case"
                />
              )}
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Tipo de desconto">
                {p => (
                  <Select
                    value={form.type}
                    onChange={v => setForm(f => ({ ...f, type: v as 'percent' | 'fixed' }))}
                    options={[
                      { value: 'percent', label: 'Porcentagem (ex: 10% off)' },
                      { value: 'fixed', label: 'Valor fixo (ex: R$ 20 off)' },
                    ]}
                    triggerId={p.id}
                    triggerClassName="panel-input flex items-center justify-between gap-2 cursor-pointer"
                  />
                )}
              </Field>
              <Field label={form.type === 'percent' ? 'Quantos % de desconto?' : 'Quantos R$ de desconto?'} required>
                {p => (
                  // Texto com teclado decimal: o type="number" perdia a
                  // vírgula do teclado brasileiro ("10,5" virava 105).
                  <div className="relative">
                    {form.type === 'fixed' && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-mid"
                      >
                        R$
                      </span>
                    )}
                    <input
                      {...p}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={form.value}
                      onChange={e => setForm(f => ({ ...f, value: e.target.value }))}
                      onBlur={() => setForm(f => ({ ...f, value: tidyCouponAmount(f.value, f.type) }))}
                      placeholder={form.type === 'percent' ? 'Ex: 10' : 'Ex: 20,00'}
                      className={`panel-input ${form.type === 'fixed' ? 'pl-12' : 'pr-10'}`}
                    />
                    {form.type === 'percent' && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-mid"
                      >
                        %
                      </span>
                    )}
                  </div>
                )}
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Valor mínimo do pedido (R$)" hint="Deixe vazio para não exigir mínimo.">
                {p => (
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-mid"
                    >
                      R$
                    </span>
                    <input
                      {...p}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={form.minOrderReais}
                      onChange={e => setForm(f => ({ ...f, minOrderReais: e.target.value }))}
                      onBlur={() => setForm(f => ({ ...f, minOrderReais: tidyCouponAmount(f.minOrderReais, 'fixed') }))}
                      placeholder="Sem mínimo"
                      className="panel-input pl-12"
                    />
                  </div>
                )}
              </Field>
              <Field label="Quantas vezes pode ser usado?">
                {p => (
                  <input
                    {...p}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={form.maxUses}
                    onChange={e => setForm(f => ({ ...f, maxUses: e.target.value }))}
                    className="panel-input"
                  />
                )}
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Quantas vezes cada cliente pode usar?">
                {p => (
                  <Select
                    value={String(form.firstPurchaseOnly ? 1 : form.perCustomer)}
                    onChange={v => setForm(f => ({ ...f, perCustomer: Number(v) }))}
                    disabled={form.firstPurchaseOnly}
                    options={[
                      { value: '1', label: '1 vez' },
                      { value: '2', label: '2 vezes' },
                      { value: '3', label: '3 vezes' },
                      { value: '0', label: 'Sem limite' },
                    ]}
                    triggerId={p.id}
                    triggerClassName="panel-input flex items-center justify-between gap-2 cursor-pointer"
                  />
                )}
              </Field>
              <label className="flex cursor-pointer items-start gap-2.5 sm:mt-7">
                <Checkbox
                  checked={form.firstPurchaseOnly}
                  onChange={e =>
                    setForm(f => ({
                      ...f,
                      firstPurchaseOnly: e.target.checked,
                      perCustomer: e.target.checked ? 1 : f.perCustomer,
                    }))
                  }
                  className="mt-px"
                />
                <span className="text-[15px] leading-snug text-ink sm:text-[13px]">
                  Só na primeira compra
                  <span className="block text-[13px] text-faint sm:text-[12px]">
                    Uma vez por cliente, e só para quem ainda não tem pedido pago.
                  </span>
                </span>
              </label>
            </div>

            <Field label="Data de validade" hint="Deixe em branco para o cupom nunca expirar.">
              {p => (
                <input
                  {...p}
                  type="date"
                  value={form.expiresAt}
                  onChange={e => setForm(f => ({ ...f, expiresAt: e.target.value }))}
                  className="panel-input"
                />
              )}
            </Field>

            {form.code && parseCouponAmount(form.value) > 0 && (
              <div className="border rounded-xl border-clay-l/20 bg-clay-l/5 px-4 py-3">
                <p className="text-[15px] text-ink sm:text-[12px]">
                  <IconInfo size={13} className="text-mid" /> <strong>Resumo:</strong> O cupom{' '}
                  <strong className="font-mono">{form.code || '...'}</strong> vai dar{' '}
                  <strong>
                    {form.type === 'percent'
                      ? `${parseCouponAmount(form.value).toLocaleString('pt-BR')}%`
                      : formatCurrency(couponValueToSave(parseCouponAmount(form.value), 'fixed'))}{' '}
                    de desconto
                  </strong>
                  {parseCouponAmount(form.minOrderReais) > 0 &&
                    ` em pedidos acima de ${formatCurrency(couponValueToSave(parseCouponAmount(form.minOrderReais), 'fixed'))}`}
                  {Number(form.maxUses) > 0 &&
                    ` e pode ser usado ${Number(form.maxUses)} vez${Number(form.maxUses) !== 1 ? 'es' : ''}`}
                  {form.firstPurchaseOnly
                    ? ' (1 vez por cliente, só na primeira compra)'
                    : form.perCustomer > 0 &&
                      ` (${form.perCustomer === 1 ? '1 vez' : `${form.perCustomer} vezes`} por cliente)`}
                  {form.expiresAt &&
                    ` até ${new Date(form.expiresAt + 'T00:00:00-03:00').toLocaleDateString('pt-BR', { timeZone: TIME_ZONE })}`}
                  .
                </p>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3.5 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.99] disabled:opacity-50 sm:text-sm"
          >
            {saving ? (
              <>
                <span className="spinner" />
                Criando…
              </>
            ) : (
              'Criar cupom'
            )}
          </button>
        </form>
      )}

      {coupons === null ? (
        <PainelSkeleton rows={3} />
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
            // Pausado esmaece só o código e o desconto: a situação e o botão
            // de reativar continuam nítidos.
            <div key={c.id} className="border border-mist bg-paper rounded-2xl px-5 py-4">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={`transition-opacity ${!c.active ? 'opacity-50' : ''}`}>
                    <span className="font-mono text-lg font-bold tracking-wider text-ink">{c.code}</span>
                    <p className="mt-0.5 text-[15px] text-mid sm:text-[13px]">
                      {discountLabel(c)}
                      {c.minOrderCents > 0 && ` em pedidos acima de ${formatCurrency(c.minOrderCents)}`}
                    </p>
                  </div>
                  {/* A situação fica escrita; o botão diz o que o toque faz
                      (antes era uma pílula "Ativo" que pausava sem avisar). */}
                  <p
                    className={`mt-1 flex items-center gap-1.5 text-[15px] font-semibold sm:text-[13px] ${c.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-mid'}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${c.active ? 'bg-emerald-600' : 'bg-faint'}`}
                    />
                    {c.active ? 'Valendo na loja' : 'Pausado, não vale na loja'}
                  </p>
                </div>
                <button
                  onClick={() => toggleActive(c.id, c.active)}
                  aria-label={`${c.active ? 'Pausar' : 'Reativar'} o cupom ${c.code}`}
                  className={`border inline-flex h-11 shrink-0 items-center px-4 text-[15px] font-semibold transition-colors sm:text-[13px] ${c.active ? 'border-mist text-ink hover:bg-warm' : 'border-ink bg-ink text-paper hover:bg-ink/80'} rounded-full`}
                >
                  {c.active ? 'Pausar' : 'Reativar'}
                </button>
              </div>
              <div
                className={`border-mist flex items-center justify-between gap-3 border-t pt-3 text-[15px] text-faint sm:text-[12px] ${!c.active ? '[&>span]:opacity-60' : ''}`}
              >
                <span>
                  Usado <strong>{c.usedCount ?? 0}</strong>
                  {c.maxUses ? (
                    <>
                      {' '}
                      de <strong>{c.maxUses}</strong>
                    </>
                  ) : null}{' '}
                  {(c.usedCount ?? 0) === 1 && !c.maxUses ? 'vez' : 'vezes'}
                  {!c.maxUses && ' · sem limite'}
                  {c.maxUsesPerCustomer
                    ? ` · ${c.maxUsesPerCustomer === 1 ? '1 vez' : `${c.maxUsesPerCustomer} vezes`} por cliente`
                    : ''}
                  {c.firstPurchaseOnly ? ' · só primeira compra' : ''}
                  {/* Ativo, mas o cliente já não consegue usar: sem o aviso o
                      lojista achava que o cupom ainda valia. */}
                  {c.maxUses && (c.usedCount ?? 0) >= c.maxUses ? (
                    <strong className="text-red-700"> · esgotado</strong>
                  ) : null}
                  {c.expiresAt && couponExpired(c.expiresAt) ? (
                    <strong className="text-red-700"> · vencido</strong>
                  ) : null}
                  {c.expiresAt &&
                    ` · Válido até ${couponExpiryDate(c.expiresAt)?.toLocaleDateString('pt-BR', { timeZone: TIME_ZONE }) ?? 'data ilegível'}`}
                </span>
                <button
                  onClick={() => remove(c.id)}
                  aria-label={`Apagar o cupom ${c.code}`}
                  className="-mr-2 -mb-1 inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 font-semibold text-red-700 transition-colors hover:text-red-800"
                >
                  Apagar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
