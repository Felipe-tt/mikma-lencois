'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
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

/** Perfil: passkeys da conta (criar e remover). */
export function PasskeyManager() {
  const { user } = useAuth();
  const supported = useSyncExternalStore(noopSubscribe, passkeySupported, () => false);
  const [list, setList] = useState<PasskeySummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    callApi<{ passkeys: PasskeySummary[] }>('/api/auth/passkey')
      .then(({ res, data }) => {
        if (alive) setList(res.ok ? (data.passkeys ?? []) : []);
      })
      .catch(() => {
        if (alive) setList([]);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  if (!user) return null;
  // Enquanto a lista carrega, o bloco já ocupa o lugar (antes surgia do
  // nada e empurrava o resto do cartão para baixo).
  if (list === null) {
    return (
      <div className="border-mist mt-6 border-t pt-5" aria-busy="true">
        <p className="text-[13.5px] font-semibold text-ink">Passkeys</p>
        <span className="skeleton mt-2 mb-4 block h-3.5 w-full max-w-[44ch]" />
        <span className="skeleton block h-11 w-36 !rounded-full" />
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
      setMsg({ ok: true, text: 'Passkey criada. Da próxima vez, é só escolher ela ao entrar.' });
    } catch (err) {
      if (!passkeyCancelled(err)) {
        setMsg({ ok: false, text: passkeyErrorText(err, 'Não foi possível criar a passkey.') });
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove(id: string) {
    if (!user) return;
    setBusy(id);
    setMsg(null);
    try {
      const { res, data } = await callApi(`/api/auth/passkey?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(data.error || 'Não foi possível remover.');
      setList(l => (l ?? []).filter(p => p.id !== id));
      setMsg({ ok: true, text: 'Passkey removida. Apague também do gerenciador de senhas do aparelho, se quiser.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Não foi possível remover.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border-mist mt-6 border-t pt-5">
      <p className="text-[13.5px] font-semibold text-ink">Passkeys</p>
      <p className="mt-1 mb-4 text-[12.5px] leading-relaxed text-mid">
        Entre com o Face ID, a digital ou o PIN do aparelho, sem digitar senha. Mais rápido e não cai em site falso.
      </p>

      {list.length > 0 && (
        <ul className="mb-4 flex flex-col gap-2.5">
          {list.map(p => (
            <li key={p.id} className="border border-mist flex items-center justify-between gap-3 rounded-xl px-4 py-3">
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] text-ink">{p.name}</span>
                <span className="block text-[11.5px] text-faint">
                  Criada em {fmtDate(p.createdAt)}
                  {p.lastUsedAt ? ` · usada em ${fmtDate(p.lastUsedAt)}` : ''}
                  {p.synced ? ' · sincronizada' : ''}
                </span>
              </span>
              <button
                onClick={() => handleRemove(p.id)}
                disabled={busy !== null}
                aria-label={`Remover passkey ${p.name}`}
                className="-my-3 min-h-11 shrink-0 py-3 text-[13px] font-medium text-mid transition-colors hover:text-red-600 disabled:opacity-50"
              >
                {busy === p.id ? 'Removendo…' : 'Remover'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {supported ? (
        <button onClick={handleCreate} disabled={busy !== null} className="btn-outline">
          {busy === 'new' ? (
            <>
              <span className="spinner-dark h-3.5 w-3.5" aria-hidden="true" /> Aguardando o aparelho…
            </>
          ) : list.length ? (
            'Criar outra passkey'
          ) : (
            'Criar passkey'
          )}
        </button>
      ) : (
        <p className="text-[12.5px] text-mid">Este navegador não suporta passkeys.</p>
      )}

      {msg && (
        <p
          role="status"
          className={`mt-3 animate-fade-in text-[12.5px] font-medium ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
