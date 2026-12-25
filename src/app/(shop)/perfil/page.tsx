'use client';
import { updateProfile } from 'firebase/auth';
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { PasskeyManager } from '@/components/auth/PasskeyManager';
import { CpfLockedHint } from '@/components/contact/CpfLockedHint';
import { useAuth } from '@/components/providers/AuthContext';
import { BackLink } from '@/components/ui/BackLink';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { Select } from '@/components/ui/Select';
import { PerfilSkeleton } from '@/components/ui/Skeleton';
import { setReturnTo } from '@/lib/auth/returnTo';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { fetchMyPii, saveMyPii } from '@/lib/platform/pii.client';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { downloadBlob } from '@/lib/shared/download';
import { maskInput } from '@/lib/shared/maskInput';
import { maskCep, maskCpf, maskPhone, onlyDigits, isValidCep, isValidPhone, BR_STATES } from '@/lib/shared/masks';
import { EMPTY_ADDRESS, toAddress, streetLine } from '@/lib/shipping/address';
import { fetchViaCep } from '@/lib/shipping/viaCep';
import type { Address } from '@/types';

export default function PerfilPage() {
  const { user, userData, loading, logout } = useAuth();
  const router = useRouter();
  const [typedName, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  // O nome chega depois do primeiro render (userData carrega à parte):
  // até a pessoa mexer no campo, ele mostra o nome salvo.
  const name = nameTouched ? typedName : (userData?.name ?? user?.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, flashSaved, clearSaved] = useFlash(2000);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Erro da exclusão aparece na própria caixa (o aviso geral fica no topo).
  const [deleteError, setDeleteError] = useState('');
  const [address, setAddress] = useState<Address | null | undefined>(undefined);
  // Celular editável (o checkout usa para preencher o pedido). O CPF só
  // aparece, parcialmente oculto: não se troca pelo perfil.
  const [phone, setPhone] = useState('');
  const [cpf, setCpf] = useState('');
  // Travado depois da primeira compra paga (lib/orders/cpfLock.ts).
  const [cpfLocked, setCpfLocked] = useState(false);
  const [savedPhone, setSavedPhone] = useState('');
  const [savedName, setSavedName] = useState<string | null>(null);
  const phoneTouched = useRef(false);
  const [addrStatus, setAddrStatus] = useState('');
  const editAddrBtn = useRef<HTMLButtonElement>(null);
  const [phoneErr, setPhoneErr] = useState('');
  const [editingAddress, setEditingAddress] = useState(false);
  const [removingAddress, setRemovingAddress] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      setReturnTo('/perfil');
      router.replace('/entrar');
    }
  }, [loading, user, router]);

  // Endereço e telefone que o checkout salvou no perfil.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    // CPF e telefone vêm da API (criptografados no banco, ver lib/platform/piiCrypto.ts).
    Promise.all([
      getDoc(doc(db, 'users', user.uid)),
      fetchMyPii(user).catch(() => ({ cpf: '', phone: '', cpfLocked: false })),
    ])
      .then(([snap, pii]) => {
        if (cancelled) return;
        const d = snap.data();
        setAddress(toAddress(d?.address));
        const ph = pii.phone ? maskPhone(pii.phone) : '';
        const cp = pii.cpf ? maskCpf(pii.cpf) : '';
        // Não apaga o que a pessoa já começou a digitar (rede lenta).
        if (!phoneTouched.current) setPhone(ph);
        setSavedPhone(ph);
        setCpf(cp);
        setCpfLocked(!!cp && !!pii.cpfLocked);
      })
      .catch(() => {
        if (!cancelled) setAddress(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (loading || !user) return <PerfilSkeleton />;

  const handleSave = async () => {
    const clean = name.trim();
    if (!clean) {
      setError('Digite seu nome.');
      return;
    }
    // Mesmas regras do Firestore: sem isso a gravação era recusada e a
    // mensagem falava em conexão.
    if (clean.length > 100 || /[<>]/.test(clean)) {
      setError('O nome pode ter até 100 caracteres, sem < ou >.');
      return;
    }
    if (phone && !isValidPhone(phone)) {
      setPhoneErr('Informe o celular com DDD');
      return;
    }
    setPhoneErr('');
    setSaving(true);
    setError('');
    try {
      await setDoc(doc(db, 'users', user.uid), { name: clean }, { merge: true });
      setSavedName(clean);
      // Atualiza também o nome do login, que é o que aparece em "Olá, X".
      if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: clean }).catch(() => {});
    } catch {
      setError('Não foi possível salvar. Verifique sua conexão e tente de novo.');
      setSaving(false);
      return;
    }
    // O servidor confere o celular (DDD e número de verdade) e responde o
    // motivo: antes qualquer recusa aparecia como falha de conexão.
    if (onlyDigits(phone) !== onlyDigits(savedPhone)) {
      try {
        await saveMyPii(user, { phone: onlyDigits(phone) });
        setSavedPhone(phone);
      } catch (err) {
        setPhoneErr(userMessage(err, 'Não foi possível salvar o celular. Tente de novo.'));
        setSaving(false);
        document.getElementById('perfil-phone')?.focus();
        return;
      }
    }
    setSaving(false);
    flashSaved();
  };

  const handleExport = async () => {
    setError('');
    setExporting(true);
    try {
      const res = await fetch('/api/user/export', {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.code === 'login_check' ? data.error : '');
      }
      downloadBlob(await res.blob(), 'meus-dados.json');
    } catch (err) {
      setError(
        (err instanceof Error && err.message) ||
          'Não foi possível exportar seus dados agora. Tente de novo em alguns minutos.',
      );
    } finally {
      setExporting(false);
    }
  };

  // A API já apaga a conta no Firebase Auth. Antes o navegador tentava
  // apagar de novo (dava erro e a pessoa ficava na página sem aviso), e
  // se a API falhasse o login era apagado mesmo assim, deixando os dados.
  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      const { res, data } = await callApi('/api/user/delete', { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(data.error ?? 'Não foi possível excluir a conta agora. Tente de novo em alguns minutos.');
      }
      await logout().catch(() => {});
      router.push('/');
    } catch (err) {
      setDeleteError(userMessage(err, 'Não foi possível excluir a conta agora.'));
      setDeleting(false);
    }
  };

  const handleRemoveAddress = async () => {
    setRemovingAddress(true);
    setError('');
    try {
      await updateDoc(doc(db, 'users', user.uid), { address: deleteField() });
      setAddress(null);
    } catch {
      setError('Não foi possível remover o endereço agora. Tente de novo.');
    } finally {
      setRemovingAddress(false);
    }
  };

  // Mesmo fluxo do "esqueci minha senha": manda o link pro e-mail da conta.
  const handleSendReset = async () => {
    if (!user.email) return;
    setSendingReset(true);
    setError('');
    try {
      const recaptchaToken = await getRecaptchaToken('send_reset');
      await fetch('/api/auth/send-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email.toLowerCase(), recaptchaToken }),
      });
      setResetSent(true);
    } catch {
      setError('Não foi possível enviar o link agora. Tente de novo em alguns minutos.');
    } finally {
      setSendingReset(false);
    }
  };

  const providers = auth.currentUser?.providerData.map(p => p.providerId) ?? [];
  const usesPassword = providers.some(id => id === 'password');
  const usesGoogle = providers.some(id => id === 'google.com');
  const initial = (name || user.email || '?').trim().charAt(0).toUpperCase();
  const dirty = name.trim() !== (savedName ?? userData?.name ?? user.displayName ?? '').trim() || phone !== savedPhone;

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href="/conta">Área do cliente</BackLink>
          <div className="flex items-center gap-5">
            <span
              aria-hidden="true"
              className="font-display flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-clay text-[1.8rem] text-paper shadow-[0_12px_28px_-14px_rgba(180,87,68,0.7)] ring-4 ring-paper"
            >
              {initial}
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
                Meus dados
              </h1>
              <p className="mt-1.5 truncate text-[13px] text-mid">{user.email}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="container-shop py-6 pb-20 sm:py-8">
        {error && (
          <p
            role="alert"
            className="border mb-6 animate-fade-in rounded-2xl border-red-200 bg-red-50 px-5 py-3.5 text-[13px] text-red-700"
          >
            {error}
          </p>
        )}

        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-2">
          {/* ── Dados pessoais ── */}
          <Card title="Dados pessoais" desc="Como a gente te chama nos pedidos e e-mails.">
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="perfil-nome" className="label">
                  Nome completo
                </label>
                <input
                  id="perfil-nome"
                  maxLength={100}
                  value={name}
                  onChange={e => {
                    setNameTouched(true);
                    setName(e.target.value);
                    clearSaved();
                  }}
                  autoComplete="name"
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="perfil-email" className="label">
                  E-mail
                </label>
                <div className="relative">
                  <input
                    id="perfil-email"
                    value={user.email ?? ''}
                    readOnly
                    aria-describedby="perfil-email-dica"
                    className="input cursor-default !bg-warm/60 pr-10 text-mid"
                  />
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    aria-hidden="true"
                    className="absolute top-1/2 right-4 -translate-y-1/2 text-faint"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0110 0v4" />
                  </svg>
                </div>
                <p id="perfil-email-dica" className="mt-1.5 text-[11.5px] text-faint">
                  É o e-mail de login, não dá pra trocar por aqui.
                </p>
              </div>
              <div>
                <label htmlFor="perfil-phone" className="label">
                  Celular / WhatsApp
                </label>
                <input
                  id="perfil-phone"
                  value={phone}
                  onChange={e => {
                    phoneTouched.current = true;
                    setPhone(maskInput(e, phone, maskPhone));
                    clearSaved();
                    setPhoneErr('');
                  }}
                  type="tel"
                  maxLength={15}
                  placeholder="(47) 99999-0000"
                  autoComplete="tel"
                  aria-invalid={!!phoneErr}
                  aria-describedby={phoneErr ? 'perfil-phone-err' : 'perfil-phone-dica'}
                  className={`input ${phoneErr ? '!border-red-400' : ''}`}
                />
                {phoneErr ? (
                  <p id="perfil-phone-err" role="alert" className="mt-1.5 text-[11.5px] text-red-600">
                    {phoneErr}
                  </p>
                ) : (
                  <p id="perfil-phone-dica" className="mt-1.5 text-[11.5px] text-faint">
                    Para avisos da entrega. Já vem preenchido no checkout.
                  </p>
                )}
              </div>
              {cpf && (
                <div>
                  <span className="label">CPF</span>
                  <p className="input tabular-nums flex cursor-default items-center justify-between !bg-warm/60 text-mid">
                    {/* Só os dígitos do meio, como em nota fiscal. */}
                    {`***.${cpf.slice(4, 7)}.${cpf.slice(8, 11)}-**`}
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      aria-hidden="true"
                      className="shrink-0 text-faint"
                    >
                      <rect x="3" y="11" width="18" height="11" rx="2" />
                      <path d="M7 11V7a5 5 0 0110 0v4" />
                    </svg>
                  </p>
                  {cpfLocked ? (
                    <CpfLockedHint />
                  ) : (
                    <p className="mt-1.5 text-[11.5px] text-faint">Para corrigir o CPF, fale com a gente.</p>
                  )}
                </div>
              )}
              <div className="flex min-h-[44px] items-center gap-3 pt-1">
                <button onClick={handleSave} disabled={saving || !dirty} className="btn-primary">
                  {saving ? (
                    <>
                      <span className="spinner h-3.5 w-3.5" /> Salvando…
                    </>
                  ) : (
                    'Salvar alterações'
                  )}
                </button>
                {saved && (
                  <span
                    role="status"
                    className="flex animate-fade-in items-center gap-1.5 text-[12.5px] font-medium text-emerald-700"
                  >
                    <svg
                      aria-hidden="true"
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    Salvo
                  </span>
                )}
              </div>
            </div>
          </Card>

          {/* ── Endereço salvo ── */}
          <Card title="Endereço de entrega" desc="Sugerido no próximo checkout. Pode trocar quando quiser.">
            {address === undefined ? (
              <div className="flex flex-col gap-2">
                <span className="skeleton h-4 w-3/4" />
                <span className="skeleton h-4 w-1/2" />
                <span className="skeleton h-4 w-1/3" />
              </div>
            ) : editingAddress ? (
              <AddressForm
                initial={address ?? EMPTY_ADDRESS}
                onCancel={() => {
                  setEditingAddress(false);
                  requestAnimationFrame(() => editAddrBtn.current?.focus());
                }}
                onSave={async next => {
                  await setDoc(doc(db, 'users', user.uid), { address: next }, { merge: true });
                  setAddress(next);
                  setEditingAddress(false);
                  setAddrStatus('Endereço salvo');
                  setTimeout(() => setAddrStatus(''), 2500);
                  // O formulário some: o foco volta para o botão de editar.
                  requestAnimationFrame(() => editAddrBtn.current?.focus());
                }}
              />
            ) : address ? (
              <div className="flex flex-col gap-5">
                <div className="flex items-start gap-3.5 rounded-2xl bg-warm/60 px-4 py-4">
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-clay/10 text-clay"
                  >
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                  </span>
                  <address className="min-w-0 text-[13.5px] leading-relaxed text-ink not-italic">
                    {streetLine(address)}
                    {address.complement ? ` · ${address.complement}` : ''}
                    <br />
                    <span className="text-mid">
                      {[address.neighborhood, [address.city, address.state].filter(Boolean).join('/')]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {address.cep && (
                      <>
                        <br />
                        <span className="text-mid">CEP {maskCep(address.cep)}</span>
                      </>
                    )}
                  </address>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <button ref={editAddrBtn} onClick={() => setEditingAddress(true)} className="btn-outline">
                    Editar endereço
                  </button>
                  <button
                    onClick={handleRemoveAddress}
                    disabled={removingAddress}
                    className="-my-3 py-3 text-[13px] font-medium text-mid transition-colors hover:text-red-600 disabled:opacity-50"
                  >
                    {removingAddress ? 'Removendo…' : 'Remover'}
                  </button>
                  {addrStatus && (
                    <span
                      role="status"
                      className="flex animate-fade-in items-center gap-1.5 text-[12.5px] font-medium text-emerald-700"
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      {addrStatus}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="border rounded-2xl border-dashed border-mist-d px-5 py-6 text-center">
                <p className="text-[13.5px] font-medium text-ink">Nenhum endereço salvo</p>
                <p className="mt-1 mb-4 text-[12.5px] text-mid">Salve agora e o checkout já vem preenchido.</p>
                <button ref={editAddrBtn} onClick={() => setEditingAddress(true)} className="btn-outline">
                  Adicionar endereço
                </button>
              </div>
            )}
          </Card>

          {/* ── Acesso e segurança ── */}
          <Card title="Acesso e segurança" desc="Como você entra na sua conta.">
            <ul className="mb-5 flex flex-col gap-2.5">
              {usesPassword && <AccessRow label="E-mail e senha" />}
              {usesGoogle && <AccessRow label="Conta Google" />}
            </ul>
            {usesPassword ? (
              resetSent ? (
                <p
                  role="status"
                  className="border animate-fade-in rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-emerald-800"
                >
                  Enviamos um link pra <strong className="font-semibold">{user.email}</strong>. Abra no mesmo aparelho
                  pra criar a nova senha.
                </p>
              ) : (
                <button onClick={handleSendReset} disabled={sendingReset} className="btn-outline">
                  <BusyLabel busy={sendingReset} idle="Alterar minha senha" busyText="Enviando…" spinner="dark" />
                </button>
              )
            ) : (
              <p className="text-[13px] leading-relaxed text-mid">
                Sua senha é a da sua conta Google. Pra trocar, use as configurações do Google.
              </p>
            )}
            <PasskeyManager />
          </Card>

          {/* ── Privacidade ── */}
          <Card
            title="Privacidade e dados"
            desc="Seus direitos pela LGPD: baixar tudo que temos sobre você ou apagar a conta."
          >
            <div className="flex flex-wrap gap-3">
              <button onClick={handleExport} disabled={exporting} className="btn-outline">
                {exporting ? (
                  <>
                    <span className="spinner-dark h-3.5 w-3.5" /> Preparando…
                  </>
                ) : (
                  <>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Baixar meus dados
                  </>
                )}
              </button>
            </div>

            <div className="border-mist mt-6 border-t pt-5">
              {!confirmDelete ? (
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="-my-3 py-3 text-[13px] font-medium text-red-700 transition-colors hover:text-red-800"
                >
                  Excluir minha conta…
                </button>
              ) : (
                <div className="border animate-fade-in rounded-2xl border-red-200 bg-red-50 p-5">
                  <p className="mb-1 text-[13.5px] font-semibold text-red-800">Excluir a conta de vez?</p>
                  <p className="mb-4 text-[12.5px] leading-relaxed text-red-700/90">
                    Seus dados, favoritos, endereço e avaliações são apagados e não dá pra desfazer. Pedidos já feitos
                    ficam guardados só pelo tempo que a lei exige.
                  </p>
                  {deleteError && (
                    <p role="alert" className="mb-4 text-[12.5px] leading-relaxed font-medium text-red-800">
                      {deleteError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={handleDelete}
                      disabled={deleting}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-[13px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-red-700 active:scale-[0.98] disabled:opacity-60"
                    >
                      {deleting ? (
                        <>
                          <span className="spinner h-3.5 w-3.5" aria-hidden="true" /> Excluindo…
                        </>
                      ) : (
                        'Sim, excluir'
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteError('');
                      }}
                      className="btn-ghost"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        <button
          onClick={logout}
          className="mt-8 -ml-4 inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13px] text-mid transition-colors hover:bg-warm hover:text-ink"
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          Sair da conta
        </button>
      </div>
    </div>
  );
}

function Card({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="border border-mist bg-paper rounded-3xl p-6 sm:p-7">
      <h2 className="font-display text-[1.35rem] leading-tight font-normal text-ink">{title}</h2>
      <p className="mt-1 mb-5 text-[13px] leading-relaxed text-mid">{desc}</p>
      {children}
    </section>
  );
}

function AccessRow({ label }: { label: string }) {
  return (
    <li className="border border-mist flex items-center justify-between gap-3 rounded-xl px-4 py-3">
      <span className="text-[13.5px] text-ink">{label}</span>
      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
        Ativo
      </span>
    </li>
  );
}

type AddrKey = 'cep' | 'street' | 'number' | 'neighborhood' | 'city' | 'state';

// Mesmos campos e validação do endereço do checkout, com a busca do CEP.
function AddressForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: Address;
  onSave: (a: Address) => Promise<void>;
  onCancel: () => void;
}) {
  const [addr, setAddr] = useState<Address>({ ...initial, cep: maskCep(initial.cep) });
  const [errors, setErrors] = useState<Partial<Record<AddrKey, string>>>({});
  const [cepLoading, setCepLoading] = useState(false);
  const [cepMsg, setCepMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const set = (k: keyof Address, v: string) => {
    setAddr(a => ({ ...a, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
  };

  // Só a resposta do último CEP digitado vale: corrigir o CEP rápido não
  // deixa a resposta atrasada do anterior sobrescrever o endereço.
  const lastCep = useRef('');
  async function lookupCep(masked: string) {
    const c = onlyDigits(masked);
    if (c.length !== 8) return;
    lastCep.current = c;
    setCepLoading(true);
    setCepMsg('');
    try {
      const d = await fetchViaCep(c);
      if (lastCep.current !== c) return;
      if (!d) {
        setCepMsg('CEP não encontrado. Confira ou preencha o endereço à mão.');
        return;
      }
      // CEP de cidade inteira vem sem rua e bairro: limpa os antigos em vez
      // de manter a rua de outra cidade.
      setAddr(a => ({
        ...a,
        street: d.street,
        neighborhood: d.neighborhood,
        city: d.city || a.city,
        state: d.state || a.state,
      }));
      if (!d.street) setCepMsg('Esse CEP é da cidade toda. Preencha a rua e o bairro.');
      setErrors({});
      // Rua veio do CEP: o próximo campo útil é o número.
      if (d.street) document.getElementById('perfil-number')?.focus();
    } catch {
      if (lastCep.current === c) setCepMsg('Não deu para buscar o CEP agora. Preencha o endereço à mão.');
    } finally {
      if (lastCep.current === c) setCepLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Partial<Record<AddrKey, string>> = {};
    if (!isValidCep(addr.cep)) errs.cep = 'Confira o CEP (8 dígitos)';
    if (!addr.street.trim()) errs.street = 'Informe o logradouro';
    if (!addr.number.trim()) errs.number = 'Informe o número (ou S/N)';
    if (!addr.neighborhood.trim()) errs.neighborhood = 'Informe o bairro';
    if (!addr.city.trim()) errs.city = 'Informe a cidade';
    if (!addr.state) errs.state = 'Escolha o estado';
    setErrors(errs);
    const first = (Object.keys(errs) as AddrKey[])[0];
    if (first) {
      document.getElementById(`perfil-${first}`)?.focus();
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      await onSave({
        cep: onlyDigits(addr.cep),
        street: addr.street.trim().slice(0, 120),
        number: addr.number.trim().slice(0, 20),
        complement: (addr.complement ?? '').trim().slice(0, 60),
        neighborhood: addr.neighborhood.trim().slice(0, 80),
        city: addr.city.trim().slice(0, 80),
        state: addr.state,
      });
    } catch {
      setSaveError('Não foi possível salvar o endereço. Verifique sua conexão e tente de novo.');
      setSaving(false);
    }
  }

  const field = (k: AddrKey | 'complement', label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const err = k !== 'complement' ? errors[k] : undefined;
    return (
      <div>
        <label htmlFor={`perfil-${k}`} className="label">
          {label}
        </label>
        <input
          id={`perfil-${k}`}
          value={addr[k] ?? ''}
          onChange={e => set(k, e.target.value)}
          aria-invalid={!!err}
          aria-describedby={err ? `perfil-${k}-err` : undefined}
          className={`input ${err ? '!border-red-400' : ''}`}
          {...props}
        />
        {err && (
          <p id={`perfil-${k}-err`} className="mt-1.5 text-[11.5px] text-red-600">
            {err}
          </p>
        )}
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex animate-fade-in flex-col gap-4">
      <div>
        <label htmlFor="perfil-cep" className="label">
          CEP
        </label>
        <div className="relative max-w-[12rem]">
          <input
            id="perfil-cep"
            value={addr.cep}
            autoFocus
            onChange={e => {
              const m = maskInput(e, addr.cep, maskCep);
              set('cep', m);
              setCepMsg('');
              if (onlyDigits(m).length === 8) lookupCep(m);
            }}
            inputMode="numeric"
            maxLength={9}
            placeholder="00000-000"
            autoComplete="postal-code"
            aria-invalid={!!errors.cep}
            aria-describedby={errors.cep ? 'perfil-cep-err' : cepMsg ? 'perfil-cep-msg' : undefined}
            className={`input ${errors.cep ? '!border-red-400' : ''}`}
          />
          {cepLoading && (
            <span role="status" className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
              <span className="spinner-dark h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Buscando o endereço do CEP…</span>
            </span>
          )}
        </div>
        {errors.cep && (
          <p id="perfil-cep-err" className="mt-1.5 text-[11.5px] text-red-600">
            {errors.cep}
          </p>
        )}
        {!errors.cep && cepMsg && (
          <p id="perfil-cep-msg" role="status" className="mt-1.5 text-[11.5px] text-mid">
            {cepMsg}
          </p>
        )}
      </div>
      {field('street', 'Logradouro', {
        maxLength: 120,
        placeholder: 'Rua, Avenida, Travessa…',
        autoComplete: 'address-line1',
      })}
      <div className="grid grid-cols-2 gap-3">
        {field('number', 'Número', { maxLength: 20, placeholder: '123 ou S/N', autoComplete: 'off' })}
        {field('complement', 'Complemento', { maxLength: 60, placeholder: 'Opcional', autoComplete: 'address-line2' })}
      </div>
      {field('neighborhood', 'Bairro', { maxLength: 80, autoComplete: 'address-level3' })}
      <div className="grid grid-cols-[1fr_96px] gap-3">
        {field('city', 'Cidade', { maxLength: 80, autoComplete: 'address-level2' })}
        <div>
          <label htmlFor="perfil-state" className="label">
            UF
          </label>
          <Select
            triggerId="perfil-state"
            name="state"
            value={addr.state}
            onChange={v => set('state', v)}
            options={[{ value: '', label: '--' }, ...BR_STATES.map(uf => ({ value: uf, label: uf }))]}
            triggerClassName={`w-full border px-3 py-3 text-sm bg-white dark:bg-warm focus:outline-none focus:ring-2 transition-[border-color,box-shadow] flex items-center justify-between gap-2 rounded-xl cursor-pointer ${errors.state ? 'border-red-400 focus:ring-red-100' : 'border-mist hover:border-ink/20 focus:border-ink/40 focus:ring-ink/5'}`}
          />
          {errors.state && <p className="mt-1.5 text-[11.5px] text-red-600">{errors.state}</p>}
        </div>
      </div>
      {saveError && (
        <p role="alert" className="text-[12.5px] text-red-600">
          {saveError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? (
            <>
              <span className="spinner h-3.5 w-3.5" /> Salvando…
            </>
          ) : (
            'Salvar endereço'
          )}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost">
          Cancelar
        </button>
      </div>
    </form>
  );
}
