'use client';
import { updateProfile } from 'firebase/auth';
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { CpfLockedHint } from '@/components/contact/CpfLockedHint';
import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { useAuth } from '@/components/providers/AuthContext';
import { Card } from '@/components/ui/Card';
import { IconLock, IconLogOut } from '@/components/ui/Icon';
import { ProfileSkeleton } from '@/components/ui/Skeleton';
import { setReturnTo } from '@/lib/auth/returnTo';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { fetchMyPii, saveMyPii } from '@/lib/platform/pii.client';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { maskInput } from '@/lib/shared/maskInput';
import { maskCpf, maskPhone, onlyDigits, isValidPhone } from '@/lib/shared/masks';
import { EMPTY_ADDRESS, toAddress } from '@/lib/shipping/address';
import type { Address } from '@/types';

import { AddressForm } from './AddressForm';
import { downloadMyData } from './downloadMyData';
import { AccessCard, NoAddress, PrivacyCard, ProfileHeader, SavedAddress, SavedMark } from './ProfileCards';

export default function ProfilePage() {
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
      pedirLogin(router);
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

  if (loading || !user) return <ProfileSkeleton />;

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
      await downloadMyData(await user.getIdToken());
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
      const res = await fetch('/api/auth/send-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email.toLowerCase(), recaptchaToken }),
      });
      // Recusado (muitos pedidos, servidor fora): dizia "Enviamos um link".
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      setResetSent(true);
    } catch (err) {
      const refused = err instanceof Error && err.name === 'Error' && err.message;
      setError(refused || 'Não foi possível enviar o link agora. Tente de novo em alguns minutos.');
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
      <ProfileHeader initial={initial} email={user.email} />

      <div className="container-shop py-6 pb-20 sm:py-8">
        {error && (
          <p
            role="alert"
            className="border mb-6 animate-fade-in rounded-2xl border-red-200 bg-red-50 px-5 py-3.5 text-[13px] text-red-700"
          >
            {error}
          </p>
        )}

        {/* Duas colunas soltas no computador: em linhas, o cartão curto ao lado
            do comprido deixava um vão no meio da página. */}
        <div className="flex flex-col items-stretch gap-4 sm:gap-5 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
            {/* ── Dados pessoais ── */}
            <Card variant="loja" title="Dados pessoais" desc="Como a gente te chama nos pedidos e e-mails.">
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
                    <IconLock
                      size={14}
                      strokeLinejoin="miter"
                      className="absolute top-1/2 right-4 -translate-y-1/2 text-faint"
                    />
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
                      <IconLock size={14} strokeLinejoin="miter" className="shrink-0 text-faint" />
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
                  {saved && <SavedMark />}
                </div>
              </div>
            </Card>

            {/* ── Endereço salvo ── */}
            <Card
              variant="loja"
              title="Endereço de entrega"
              desc="Sugerido no próximo checkout. Pode trocar quando quiser."
            >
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
                <SavedAddress
                  address={address}
                  editAddrBtn={editAddrBtn}
                  onEdit={() => setEditingAddress(true)}
                  onRemove={handleRemoveAddress}
                  removing={removingAddress}
                  status={addrStatus}
                />
              ) : (
                <NoAddress editAddrBtn={editAddrBtn} onEdit={() => setEditingAddress(true)} />
              )}
            </Card>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
            {/* ── Acesso e segurança ── */}
            <AccessCard
              usesPassword={usesPassword}
              usesGoogle={usesGoogle}
              resetSent={resetSent}
              email={user.email}
              sendingReset={sendingReset}
              onSendReset={handleSendReset}
            />

            {/* ── Privacidade ── */}
            <PrivacyCard
              exporting={exporting}
              onExport={handleExport}
              confirmDelete={confirmDelete}
              setConfirmDelete={setConfirmDelete}
              deleteError={deleteError}
              setDeleteError={setDeleteError}
              deleting={deleting}
              onDelete={handleDelete}
            />
          </div>
        </div>

        <button
          onClick={logout}
          className="mt-8 -ml-4 inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13px] text-mid transition-colors hover:bg-warm hover:text-ink"
        >
          <IconLogOut size={14} strokeLinejoin="miter" />
          Sair da conta
        </button>
      </div>
    </div>
  );
}
