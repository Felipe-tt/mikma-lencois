'use client';
import { multiFactor, TotpMultiFactorGenerator, type MultiFactorInfo, type TotpSecret } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { auth } from '@/lib/firebase/client';
import { callApi } from '@/lib/platform/callApi';
import { onlyDigits } from '@/lib/shared/masks';
import { TOTP_CUTOFF_MS, approvedFactorIds } from '@/lib/staff/staffMfa';
import { formatDate } from '@/lib/utils/format';

const errCode = (e: unknown) => (e as { code?: string } | null)?.code ?? '';

function friendly(e: unknown): string {
  const c = errCode(e);
  if (c === 'auth/requires-recent-login') {
    return 'Por segurança, saia e entre de novo antes de mexer na verificação em duas etapas.';
  }
  if (c === 'auth/invalid-verification-code') return 'Código incorreto. Confira no app e tente de novo.';
  if (c === 'auth/operation-not-allowed') {
    return 'A verificação por app ainda não foi ligada no Firebase. Avise o admin.';
  }
  if (c === 'auth/unverified-email') return 'Confirme seu e-mail antes de ligar a verificação em duas etapas.';
  return 'Não foi possível concluir. Tente de novo.';
}

/**
 * App autenticador (TOTP do Firebase Auth): ligar com QR code, ver e
 * desligar. Usado em /painel/seguranca e na tela obrigatória do PainelGuard.
 */
/** bare: sem a moldura de cartão, para ir dentro de outro cartão (tela obrigatória). */
export function TotpSetup({ onEnrolled, bare = false }: { onEnrolled?: () => void; bare?: boolean } = {}) {
  const [factors, setFactors] = useState<MultiFactorInfo[]>([]);
  const [secret, setSecret] = useState<TotpSecret | null>(null);
  const [qr, setQr] = useState('');
  const [uri, setUri] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [approved, setApproved] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) return;
    await u.reload();
    setFactors([...multiFactor(u).enrolledFactors]);
    setApproved(approvedFactorIds((await u.getIdTokenResult()).claims));
  }, []);

  useEffect(() => {
    let alive = true;
    auth.currentUser?.getIdTokenResult().then(t => {
      if (!alive || !auth.currentUser) return;
      setFactors([...multiFactor(auth.currentUser).enrolledFactors]);
      setApproved(approvedFactorIds(t.claims));
    });
    return () => {
      alive = false;
    };
  }, []);

  async function start() {
    const u = auth.currentUser;
    if (!u) return;
    setBusy(true);
    setMsg(null);
    try {
      // Avisa o servidor antes: o TOTP só vale se o cadastro começou numa
      // sessão com a segunda etapa (ou for o primeiro fator da conta).
      // Recusa aqui não impede: o primeiro fator é aprovado sem intenção.
      await callApi('/api/auth/totp', { method: 'POST', body: { step: 'intent' } }).catch(() => null);
      const s = await TotpMultiFactorGenerator.generateSecret(await multiFactor(u).getSession());
      const link = s.generateQrCodeUrl(u.email ?? 'equipe', 'Mikma Lençóis');
      const QR = (await import('qrcode')).default;
      setQr(await QR.toDataURL(link, { margin: 1, width: 220 }));
      setUri(link);
      setSecret(s);
      setCode('');
    } catch (e) {
      setMsg({ ok: false, text: friendly(e) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const u = auth.currentUser;
    if (!u || !secret) return;
    setBusy(true);
    setMsg(null);
    try {
      const before = new Set(multiFactor(u).enrolledFactors.map(f => f.uid));
      await multiFactor(u).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret, code), 'App autenticador');
      setSecret(null);
      setQr('');
      setUri('');
      const added = multiFactor(u).enrolledFactors.find(f => !before.has(f.uid));
      const { res, data } = added
        ? await callApi('/api/auth/totp', { method: 'POST', body: { step: 'approve', factorId: added.uid } })
        : { res: null, data: null };
      await u.getIdToken(true).catch(() => null);
      await refresh();
      if (res && !res.ok) {
        setMsg({ ok: false, text: data?.error ?? 'Não foi possível aprovar o app autenticador. Tente de novo.' });
        return;
      }
      setMsg({ ok: true, text: 'Pronto. Nos próximos logins com senha ou Google, o site pede o código do app.' });
      onEnrolled?.();
    } catch (err) {
      setMsg({ ok: false, text: friendly(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(f: MultiFactorInfo) {
    const u = auth.currentUser;
    if (!u) return;
    const { confirmed } = await confirmDialog({
      message: 'Desligar o app autenticador?',
      detail: 'Sem ele, sua conta da equipe só entra no painel com passkey.',
      confirmLabel: 'Desligar',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    setMsg(null);
    try {
      await multiFactor(u).unenroll(f);
      setMsg({ ok: true, text: 'App autenticador desligado.' });
      await refresh();
    } catch (err) {
      setMsg({ ok: false, text: friendly(err) });
    } finally {
      setBusy(false);
    }
  }

  const totp = factors.filter(f => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  const groupedKey = secret?.secretKey.replace(/(.{4})/g, '$1 ').trim();

  return (
    <section className={bare ? '' : 'border border-mist bg-paper rounded-2xl p-5 sm:p-6'}>
      <p className="text-[15px] font-semibold text-ink sm:text-[14px]">App autenticador</p>
      <p className="mt-1 text-[15px] leading-relaxed text-mid sm:text-[12.5px]">
        Um app de códigos no celular, como o Google Authenticator ou o app Senhas do iPhone. Toda vez que você entrar
        com senha, o site pede o número de 6 dígitos que aparece nele.
      </p>

      {totp.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2.5">
          {totp.map(f => (
            <li key={f.uid} className="border border-mist flex items-center justify-between gap-3 rounded-xl px-4 py-3">
              <span className="text-[15px] text-ink sm:text-[13.5px]">
                {f.displayName || 'App autenticador'}
                <span className="block text-[13px] text-faint sm:text-[12px]">
                  Ligado em {formatDate(f.enrollmentTime)}
                </span>
                {!approved.includes(f.uid) && !(Date.parse(f.enrollmentTime) < TOTP_CUTOFF_MS) && (
                  <span className="block text-[13px] font-medium text-red-700 sm:text-[12px]">
                    Não aprovado: não vale para entrar. Se não foi você, desligue e troque a senha.
                  </span>
                )}
              </span>
              <button
                onClick={() => remove(f)}
                disabled={busy}
                className="-my-2 inline-flex min-h-12 shrink-0 items-center px-1 text-[15px] font-medium text-mid hover:text-red-600 disabled:opacity-50 sm:text-[13px]"
              >
                Desligar
              </button>
            </li>
          ))}
        </ul>
      )}

      {totp.length === 0 && !secret && (
        <button
          onClick={start}
          disabled={busy}
          className={
            bare ? 'btn-primary mt-5 h-12 w-full text-[15px] font-semibold sm:text-[14px]' : 'btn-outline mt-4'
          }
        >
          {busy ? 'Preparando…' : 'Ligar app autenticador'}
        </button>
      )}

      {secret && (
        <form onSubmit={confirm} className="mt-5 flex flex-col gap-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-mid sm:text-[13px]">
            <li>No app autenticador, toque em adicionar e leia o QR code.</li>
            <li>
              Ou, no mesmo celular,{' '}
              <a href={uri} className="text-ink underline">
                abra direto no app
              </a>
              , ou digite a chave abaixo.
            </li>
            <li>Digite o código de 6 dígitos que o app mostrar.</li>
          </ol>
          {qr && (
            <img
              src={qr}
              alt="QR code para o app autenticador"
              width={220}
              height={220}
              className="border border-mist self-start rounded-xl"
            />
          )}
          <code className="self-start rounded-lg bg-warm px-3 py-2 text-[15px] tracking-wider break-all text-ink sm:text-[13px]">
            {groupedKey}
          </code>
          <input
            value={code}
            onChange={e => setCode(onlyDigits(e.target.value).slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Código de 6 dígitos"
            placeholder="000000"
            className="border border-mist w-40 rounded-xl px-4 py-3 text-center text-[18px] tracking-[0.3em] outline-none focus:border-ink"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSecret(null);
                setQr('');
              }}
              className="btn-outline"
            >
              Cancelar
            </button>
            <button type="submit" disabled={busy || code.length !== 6} className="btn-primary disabled:opacity-50">
              Confirmar
            </button>
          </div>
        </form>
      )}

      {msg && (
        <p
          role="status"
          className={`mt-3 text-[15px] font-medium sm:text-[12.5px] ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
        >
          {msg.text}
        </p>
      )}
    </section>
  );
}
