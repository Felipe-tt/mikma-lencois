'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadFailed } from '@/components/ui/LoadFailed';
import {
  createPasskey,
  passkeyCancelled,
  passkeyErrorText,
  passkeySupported,
  type PasskeySummary,
} from '@/lib/auth/passkey.client';
import { callApi } from '@/lib/platform/callApi';
import { TIME_ZONE } from '@/lib/utils/format';

const noopSubscribe = () => () => {};
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TIME_ZONE });

/**
 * Perfil e painel: passkeys da conta (criar e remover). Na tela, em palavras
 * do dia a dia: "entrar com a digital ou o rosto". O nome "passkey" aparece
 * uma vez, porque é ele que está no botão da tela de entrar.
 */
export function PasskeyManager() {
  const { user } = useAuth();
  const supported = useSyncExternalStore(noopSubscribe, passkeySupported, () => false);
  const [list, setList] = useState<PasskeySummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    callApi<{ passkeys: PasskeySummary[] }>('/api/auth/passkey')
      .then(({ res, data }) => {
        if (!alive) return;
        if (res.ok) setList(data.passkeys ?? []);
        else setFailed(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [user, attempt]);

  if (!user) return null;
  // Falha não é "nenhum aparelho": quem perdeu o celular achava que ele já
  // tinha saído da conta.
  if (failed) {
    return (
      <div className="border-mist mt-6 border-t pt-5">
        <p className="mb-3 text-[15px] font-semibold text-ink">Entrar com a digital ou o rosto</p>
        <LoadFailed
          what="os seus aparelhos"
          onRetry={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}
        />
      </div>
    );
  }
  // Enquanto a lista carrega, o bloco já ocupa o lugar (antes surgia do
  // nada e empurrava o resto do cartão para baixo).
  if (list === null) {
    return (
      <div className="border-mist mt-6 border-t pt-5" aria-busy="true">
        <p className="text-[15px] font-semibold text-ink">Entrar com a digital ou o rosto</p>
        <span className="skeleton mt-2 mb-4 block h-3.5 w-full max-w-[44ch]" />
        <span className="skeleton block h-12 w-48 !rounded-full" />
      </div>
    );
  }

  async function handleCreate() {
    if (!user) return;
    setBusy('new');
    setMsg(null);
    try {
      const pk = await createPasskey(await user.getIdToken());
      setList(l => [...(l ?? []), pk]);
      setMsg({ ok: true, text: 'Pronto. Da próxima vez, entre com a digital ou o rosto, sem digitar a senha.' });
    } catch (err) {
      if (!passkeyCancelled(err)) {
        setMsg({ ok: false, text: passkeyErrorText(err, 'Não deu para cadastrar este aparelho. Tente de novo.') });
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove(id: string, name: string) {
    if (!user) return;
    const { confirmed } = await confirmDialog({
      message: `Remover o acesso "${name}"?`,
      detail:
        'Depois disso, não dá mais para entrar com a digital ou o rosto por ele. Se mudar de ideia, é só cadastrar de novo.',
      confirmLabel: 'Remover',
      cancelLabel: 'Manter',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(id);
    setMsg(null);
    try {
      const { res, data } = await callApi(`/api/auth/passkey?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(data.error || 'Não foi possível remover.');
      setList(l => (l ?? []).filter(p => p.id !== id));
      setMsg({ ok: true, text: 'Removido. Se quiser, apague também nas senhas salvas do aparelho.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Não foi possível remover.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border-mist mt-6 border-t pt-5">
      <p className="text-[15px] font-semibold text-ink">Entrar com a digital ou o rosto</p>
      <p className="mt-1 mb-4 text-[13px] leading-relaxed text-mid">
        Use a digital, o rosto ou o PIN do aparelho no lugar da senha. É mais rápido e não cai em site falso. Na tela de
        entrar, esse jeito se chama passkey.
      </p>

      {list.length > 0 && (
        <ul className="mb-4 flex flex-col gap-2.5">
          {list.map(p => (
            <li key={p.id} className="border border-mist flex items-center justify-between gap-3 rounded-xl px-4 py-3">
              <span className="min-w-0">
                <span className="block truncate text-[15px] text-ink sm:text-[14px]">{p.name}</span>
                <span className="block text-sm text-faint sm:text-[12px]">
                  Criada em {fmtDate(p.createdAt)}
                  {p.lastUsedAt ? ` · usada em ${fmtDate(p.lastUsedAt)}` : ''}
                  {p.synced ? ' · vale nos seus outros aparelhos' : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => handleRemove(p.id, p.name)}
                disabled={busy !== null}
                aria-label={`Remover o acesso ${p.name}`}
                className="-my-3 -mr-2 min-h-12 shrink-0 rounded-full px-2 py-3 text-[15px] font-medium text-mid transition-colors hover:text-red-600 disabled:opacity-50 sm:text-[13px]"
              >
                {busy === p.id ? 'Removendo…' : 'Remover'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {supported ? (
        <button type="button" onClick={handleCreate} disabled={busy !== null} className="btn-outline min-h-12">
          {busy === 'new' ? (
            <>
              <span className="spinner-dark h-3.5 w-3.5" aria-hidden="true" /> Aguardando o aparelho…
            </>
          ) : list.length ? (
            'Cadastrar mais um aparelho'
          ) : (
            'Cadastrar este aparelho'
          )}
        </button>
      ) : (
        <p className="text-[15px] text-mid sm:text-[13px]">
          Este navegador não permite entrar com a digital ou o rosto.
        </p>
      )}

      {msg && (
        <p
          role="status"
          className={`mt-3 animate-fade-in text-[15px] font-medium sm:text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
