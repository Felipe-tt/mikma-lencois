'use client';
import type { RefObject } from 'react';

import { PasskeyManager } from '@/components/auth/PasskeyManager';
import { CpfLockedHint } from '@/components/contact/CpfLockedHint';
import { BackLink } from '@/components/ui/BackLink';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { Card } from '@/components/ui/Card';
import { IconCheck, IconLock, IconPin } from '@/components/ui/Icon';
import { maskCep } from '@/lib/shared/masks';
import { streetLine } from '@/lib/shipping/address';
import type { Address } from '@/types';

// Partes do perfil (page.tsx): cabeçalho, endereço salvo, acesso e segurança,
// privacidade e dados.

export function EmailField({ email }: { email: string | null }) {
  return (
    <div>
      <label htmlFor="perfil-email" className="label">
        E-mail
      </label>
      <div className="relative">
        <input
          id="perfil-email"
          value={email ?? ''}
          readOnly
          aria-describedby="perfil-email-dica"
          className="input cursor-default !bg-warm/60 pr-10 text-mid"
        />
        <IconLock size={14} strokeLinejoin="miter" className="absolute top-1/2 right-4 -translate-y-1/2 text-faint" />
      </div>
      <p id="perfil-email-dica" className="mt-1.5 text-[11.5px] text-faint">
        É o e-mail de login, não dá pra trocar por aqui.
      </p>
    </div>
  );
}

export function CpfField({ cpf, locked }: { cpf: string; locked: boolean }) {
  return (
    <div>
      <span className="label">CPF</span>
      <p className="input tabular-nums flex cursor-default items-center justify-between !bg-warm/60 text-mid">
        {/* Só os dígitos do meio, como em nota fiscal. */}
        {`***.${cpf.slice(4, 7)}.${cpf.slice(8, 11)}-**`}
        <IconLock size={14} strokeLinejoin="miter" className="shrink-0 text-faint" />
      </p>
      {locked ? (
        <CpfLockedHint />
      ) : (
        <p className="mt-1.5 text-[11.5px] text-faint">Para corrigir o CPF, fale com a gente.</p>
      )}
    </div>
  );
}

/** Erro da ação, logo abaixo do botão dela. */
export function ActionError({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="mt-3 animate-fade-in text-[13px] leading-relaxed text-red-700">
      {text}
    </p>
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

export function AccessCard({
  usesPassword,
  usesGoogle,
  resetSent,
  resetWait,
  email,
  sendingReset,
  onSendReset,
  error,
}: {
  usesPassword: boolean;
  usesGoogle: boolean;
  resetSent: boolean;
  resetWait: boolean;
  email: string | null;
  sendingReset: boolean;
  onSendReset: () => void;
  error: string;
}) {
  return (
    <Card variant="loja" title="Acesso e segurança" desc="Como você entra na sua conta.">
      <ul className="mb-5 flex flex-col gap-2.5">
        {usesPassword && <AccessRow label="E-mail e senha" />}
        {usesGoogle && <AccessRow label="Conta Google" />}
      </ul>
      {usesPassword ? (
        <>
          {resetSent && (
            <p
              role="status"
              className="border mb-3 animate-fade-in rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-emerald-800"
            >
              Enviamos um link pra <strong className="font-semibold">{email}</strong>. Ele vale por 15 minutos. Não
              chegou? Veja no spam{resetWait ? ' ou espere um minuto para pedir outro' : ''}.
            </p>
          )}
          <button onClick={onSendReset} disabled={sendingReset || resetWait} className="btn-outline">
            <BusyLabel
              busy={sendingReset}
              idle={resetSent ? 'Enviar de novo' : 'Alterar minha senha'}
              busyText="Enviando…"
              spinner="dark"
            />
          </button>
        </>
      ) : (
        <p className="text-[13px] leading-relaxed text-mid">
          Sua senha é a da sua conta Google. Pra trocar, use as configurações do Google.
        </p>
      )}
      <ActionError text={error} />
      <PasskeyManager />
    </Card>
  );
}

export function PrivacyCard({
  exporting,
  error,
  onExport,
  confirmDelete,
  setConfirmDelete,
  deleteError,
  setDeleteError,
  deleting,
  onDelete,
}: {
  exporting: boolean;
  error: string;
  onExport: () => void;
  confirmDelete: boolean;
  setConfirmDelete: (v: boolean) => void;
  deleteError: string;
  setDeleteError: (v: string) => void;
  deleting: boolean;
  onDelete: () => void;
}) {
  return (
    <Card
      variant="loja"
      title="Privacidade e dados"
      desc="Seus direitos pela LGPD: baixar tudo que temos sobre você ou apagar a conta."
    >
      <div className="flex flex-wrap gap-3">
        <button onClick={onExport} disabled={exporting} className="btn-outline">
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
      <ActionError text={error} />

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
              Seus dados, favoritos, endereço e avaliações são apagados e não dá pra desfazer. Pedidos já feitos ficam
              guardados só pelo tempo que a lei exige.
            </p>
            {deleteError && (
              <p role="alert" className="mb-4 text-[12.5px] leading-relaxed font-medium text-red-800">
                {deleteError}
              </p>
            )}
            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={onDelete}
                disabled={deleting}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-[13px] font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-red-700 active:scale-[0.98] disabled:opacity-60"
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
  );
}

export function SavedAddress({
  address,
  editAddrBtn,
  onEdit,
  onRemove,
  removing,
  status,
}: {
  address: Address;
  editAddrBtn: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
  onRemove: () => void;
  removing: boolean;
  status: string;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3.5 rounded-2xl bg-warm/60 px-4 py-4">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-clay/10 text-clay"
        >
          <IconPin strokeWidth={1.7} />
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
        <button ref={editAddrBtn} onClick={onEdit} className="btn-outline">
          Editar endereço
        </button>
        <button
          onClick={onRemove}
          disabled={removing}
          className="-my-3 py-3 text-[13px] font-medium text-mid transition-colors hover:text-red-600 disabled:opacity-50"
        >
          {removing ? 'Removendo…' : 'Remover'}
        </button>
        {status && (
          <span
            role="status"
            className="flex animate-fade-in items-center gap-1.5 text-[12.5px] font-medium text-emerald-700"
          >
            <IconCheck size={13} strokeWidth={2.5} strokeLinejoin="miter" />
            {status}
          </span>
        )}
      </div>
    </div>
  );
}

export function NoAddress({
  editAddrBtn,
  onEdit,
}: {
  editAddrBtn: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
}) {
  return (
    <div className="border rounded-2xl border-dashed border-mist-d px-5 py-6 text-center">
      <p className="text-[13.5px] font-medium text-ink">Nenhum endereço salvo</p>
      <p className="mt-1 mb-4 text-[12.5px] text-mid">Salve agora e o checkout já vem preenchido.</p>
      <button ref={editAddrBtn} onClick={onEdit} className="btn-outline">
        Adicionar endereço
      </button>
    </div>
  );
}

export function ProfileHeader({ initial, email }: { initial: string; email: string | null }) {
  return (
    <div className="border-mist border-b bg-warm/60">
      <div className="container-shop py-6 sm:py-8">
        <BackLink href="/conta">Área do cliente</BackLink>
        <div className="flex items-center gap-5">
          <span
            aria-hidden="true"
            className="font-display flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-clay text-[1.8rem] text-paper ring-4 ring-paper"
          >
            {initial}
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
              Meus dados
            </h1>
            <p className="mt-1.5 truncate text-[13px] text-mid">{email}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SavedMark() {
  return (
    <span
      role="status"
      className="flex animate-fade-in items-center gap-1.5 text-[12.5px] font-medium text-emerald-700"
    >
      <IconCheck size={13} strokeWidth={2.5} strokeLinejoin="miter" />
      Salvo
    </span>
  );
}
