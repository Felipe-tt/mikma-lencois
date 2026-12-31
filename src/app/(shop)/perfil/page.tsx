'use client';
import { updateProfile } from 'firebase/auth';
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { useAuth } from '@/components/providers/AuthContext';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconLogOut } from '@/components/ui/Icon';
import { LoadFailed } from '@/components/ui/LoadFailed';
import { ProfileSkeleton } from '@/components/ui/Skeleton';
import { requestPasswordReset } from '@/lib/auth/requestPasswordReset';
import { setReturnTo } from '@/lib/auth/returnTo';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { fetchMyPii, saveMyPii } from '@/lib/platform/pii.client';
import { savedOrQueued } from '@/lib/platform/queuedWrite';
import { userMessage } from '@/lib/platform/userMessage';
import { maskInput } from '@/lib/shared/maskInput';
import { maskCpf, maskPhone, onlyDigits, isValidPhone, phoneMask } from '@/lib/shared/masks';
import { EMPTY_ADDRESS, toAddress } from '@/lib/shipping/address';
import type { Address } from '@/types';

import { AddressForm } from './AddressForm';
import { downloadMyData } from './downloadMyData';
import {
  AccessCard,
  ActionError,
  NoAddress,
  PrivacyCard,
  ProfileHeader,
  SavedAddress,
  SavedMark,
  CpfField,
  EmailField,
} from './ProfileCards';

const WAITING = 'Sem internet agora. Salvamos sozinhos quando o sinal voltar: deixe o site aberto.';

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
  // O erro sai no cartão da ação: num aviso no topo, quem estava lá embaixo
  // no celular só via o botão girar e voltar.
  const [error, setErrorAt] = useState<{ at: 'dados' | 'endereco' | 'senha' | 'privacidade'; text: string } | null>(
    null,
  );
  const clearError = () => setErrorAt(null);
  const errorAt = (at: string) => (error?.at === at ? error.text : '');
  // Leitura que falhou não é "não tem": diz e deixa tentar de novo.
  const [failed, setFailed] = useState({ address: false, pii: false });
  const [attempt, setAttempt] = useState(0);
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
  // O servidor aceita poucos envios seguidos: espera um minuto entre eles.
  const [resetWait, holdReset] = useFlash(60_000);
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
    Promise.all([getDoc(doc(db, 'users', user.uid)), fetchMyPii(user).catch(() => null)])
      .then(([snap, pii]) => {
        if (cancelled) return;
        const d = snap.data();
        setAddress(toAddress(d?.address));
        setFailed({ address: false, pii: !pii });
        if (!pii) return;
        const ph = pii.phone ? maskPhone(pii.phone) : '';
        const cp = pii.cpf ? maskCpf(pii.cpf) : '';
        // Não apaga o que a pessoa já começou a digitar (rede lenta).
        if (!phoneTouched.current) setPhone(ph);
        setSavedPhone(ph);
        setCpf(cp);
        setCpfLocked(!!cp && !!pii.cpfLocked);
      })
      .catch(() => {
        if (!cancelled) setFailed({ address: true, pii: true });
      });
    return () => {
      cancelled = true;
    };
  }, [user, attempt]);

  const retry = () => {
    setFailed({ address: false, pii: false });
    setAttempt(n => n + 1);
  };

  if (loading || !user) return <ProfileSkeleton />;

  const handleSave = async () => {
    const clean = name.trim();
    if (!clean) {
      setErrorAt({ at: 'dados', text: 'Digite seu nome.' });
      return;
    }
    // Mesmas regras do Firestore: sem isso a gravação era recusada e a
    // mensagem falava em conexão.
    if (clean.length > 100 || /[<>]/.test(clean)) {
      setErrorAt({ at: 'dados', text: 'O nome pode ter até 100 caracteres, sem < ou >.' });
      return;
    }
    if (phone && !isValidPhone(phone)) {
      setPhoneErr('Informe o celular com DDD');
      return;
    }
    setPhoneErr('');
    setSaving(true);
    clearError();
    try {
      const how = await savedOrQueued(setDoc(doc(db, 'users', user.uid), { name: clean }, { merge: true }));
      if (how === 'queued') {
        const phoneToo = onlyDigits(phone) !== onlyDigits(savedPhone);
        if (!phoneToo) setSavedName(clean);
        setErrorAt({
          at: 'dados',
          text: phoneToo ? 'Sem internet agora. Salve de novo quando o sinal voltar.' : WAITING,
        });
        setSaving(false);
        return;
      }
      setSavedName(clean);
      // Atualiza também o nome do login, que é o que aparece em "Olá, X".
      if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: clean }).catch(() => {});
    } catch {
      setErrorAt({ at: 'dados', text: 'Não foi possível salvar. Verifique sua conexão e tente de novo.' });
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
    clearError();
    setExporting(true);
    try {
      await downloadMyData(await user.getIdToken());
    } catch (err) {
      setErrorAt({
        at: 'privacidade',
        text:
          (err instanceof Error && err.message) ||
          'Não foi possível exportar seus dados agora. Tente de novo em alguns minutos.',
      });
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
    const { confirmed } = await confirmDialog({
      message: 'Remover o endereço?',
      detail: 'Na próxima compra você digita de novo. Os pedidos já feitos não mudam.',
      confirmLabel: 'Remover',
      cancelLabel: 'Manter o endereço',
      variant: 'danger',
    });
    if (!confirmed) return;
    setRemovingAddress(true);
    clearError();
    try {
      const how = await savedOrQueued(updateDoc(doc(db, 'users', user.uid), { address: deleteField() }));
      setAddress(null);
      if (how === 'queued') setErrorAt({ at: 'endereco', text: WAITING });
      requestAnimationFrame(() => editAddrBtn.current?.focus());
    } catch {
      setErrorAt({ at: 'endereco', text: 'Não foi possível remover o endereço agora. Tente de novo.' });
    } finally {
      setRemovingAddress(false);
    }
  };

  // Mesmo fluxo do "esqueci minha senha": manda o link pro e-mail da conta.
  const handleSendReset = async () => {
    if (!user.email) return;
    setSendingReset(true);
    clearError();
    try {
      await requestPasswordReset(user.email);
      setResetSent(true);
      holdReset();
    } catch (err) {
      const refused = err instanceof Error && err.name === 'Error' && err.message;
      setErrorAt({
        at: 'senha',
        text: refused || 'Não foi possível enviar o link agora. Tente de novo em alguns minutos.',
      });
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
                <EmailField email={user.email} />
                <div>
                  <label htmlFor="perfil-phone" className="label">
                    Celular / WhatsApp
                  </label>
                  <input
                    id="perfil-phone"
                    value={phone}
                    onChange={e => {
                      phoneTouched.current = true;
                      setPhone(maskInput(e, phone, phoneMask));
                      clearSaved();
                      setPhoneErr('');
                    }}
                    type="tel"
                    placeholder="(47) 99999-0000"
                    autoComplete="tel-national"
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
                {failed.pii && !failed.address && <LoadFailed what="seu celular e CPF" onRetry={retry} />}
                {cpf && <CpfField cpf={cpf} locked={cpfLocked} />}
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
                <ActionError text={errorAt('dados')} />
              </div>
            </Card>

            {/* ── Endereço salvo ── */}
            <Card
              variant="loja"
              title="Endereço de entrega"
              desc="Sugerido no próximo checkout. Pode trocar quando quiser."
            >
              {failed.address ? (
                <LoadFailed what="o endereço" onRetry={retry} />
              ) : address === undefined ? (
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
                    const how = await savedOrQueued(
                      setDoc(doc(db, 'users', user.uid), { address: next }, { merge: true }),
                    );
                    clearError();
                    setAddress(next);
                    setEditingAddress(false);
                    if (how === 'queued') setErrorAt({ at: 'endereco', text: WAITING });
                    else {
                      setAddrStatus('Endereço salvo');
                      setTimeout(() => setAddrStatus(''), 2500);
                    }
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
              <ActionError text={errorAt('endereco')} />
            </Card>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
            {/* ── Acesso e segurança ── */}
            <AccessCard
              usesPassword={usesPassword}
              usesGoogle={usesGoogle}
              resetSent={resetSent}
              resetWait={resetWait}
              email={user.email}
              sendingReset={sendingReset}
              onSendReset={handleSendReset}
              error={errorAt('senha')}
            />

            {/* ── Privacidade ── */}
            <PrivacyCard
              exporting={exporting}
              error={errorAt('privacidade')}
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
