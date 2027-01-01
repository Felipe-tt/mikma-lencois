'use client';
import { useEffect, useId, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadFailed } from '@/components/ui/LoadFailed';
import { useNow } from '@/lib/hooks/useClientOnly';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { formatDate } from '@/lib/utils/format';

interface CertInfo {
  titular: string;
  cnpj: string | null;
  validFrom: string;
  validTo: string;
}
const fmt = (iso: string) => formatDate(iso);

/**
 * Importação do certificado digital A1 (.pfx) para a nota fiscal (só admin).
 * O arquivo e a senha vão uma vez para o servidor, que guarda criptografado;
 * a tela só mostra titular, CNPJ e validade.
 */
export function NfeCertificate({ user }: { user: { getIdToken: () => Promise<string> } | null }) {
  const [info, setInfo] = useState<CertInfo | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useId();

  async function api(init?: { method: 'POST' | 'DELETE'; body?: unknown }) {
    const { res, data } = await callApi<{ certificate: CertInfo | null }>('/api/painel/nfe', init);
    if (!res.ok) throw new Error(data.error ?? 'Não foi possível falar com o servidor.');
    return data as { certificate: CertInfo | null };
  }

  useEffect(() => {
    if (!user) return;
    api()
      .then(d => setInfo(d.certificate))
      .catch(() => setFailed(true));
  }, [user, attempt]);

  async function upload() {
    if (!file || !password) return;
    if (file.size > 100_000) {
      setMsg({ ok: false, text: 'Arquivo grande demais para um certificado A1 (.pfx).' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      bytes.forEach(b => {
        binary += String.fromCharCode(b);
      });
      const d = await api({ method: 'POST', body: { pfxBase64: btoa(binary), password } });
      setInfo(d.certificate);
      setFailed(false);
      setFile(null);
      setPassword('');
      setMsg({ ok: true, text: 'Certificado importado.' });
    } catch (err) {
      setMsg({ ok: false, text: userMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const { confirmed } = await confirmDialog({
      message: 'Remover o certificado?',
      detail: 'Nenhuma nota fiscal será emitida até você importar outro.',
      confirmLabel: 'Remover certificado',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await api({ method: 'DELETE' });
      setInfo(null);
      setMsg({ ok: true, text: 'Certificado removido.' });
    } catch (err) {
      setMsg({ ok: false, text: userMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const now = useNow();
  // Sem hora ainda (hidratação): sem aviso de vencimento.
  const daysLeft = info && now !== null ? Math.floor((Date.parse(info.validTo) - now) / 86_400_000) : Infinity;

  return (
    <div className="flex flex-col gap-3">
      {failed ? (
        <LoadFailed
          what="o certificado"
          onRetry={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}
        />
      ) : info === undefined ? (
        <p className="text-[15px] text-faint sm:text-[12px]">Carregando…</p>
      ) : info ? (
        <div className="border border-mist rounded-lg px-3 py-2.5">
          <p className="text-[15px] font-semibold text-ink sm:text-[13px]">{info.titular}</p>
          <p className="text-[15px] text-mid sm:text-[12px]">
            {info.cnpj ? `CNPJ ${info.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')} · ` : ''}
            válido até {fmt(info.validTo)}
          </p>
          {daysLeft <= 30 && (
            <p className="mt-1 text-[15px] font-semibold text-clay sm:text-[12px]">
              {daysLeft < 0
                ? 'Vencido: as notas não saem até importar um novo.'
                : `Vence ${daysLeft === 0 ? 'hoje' : daysLeft === 1 ? 'amanhã' : `em ${daysLeft} dias`}: renove e importe o novo.`}
            </p>
          )}
        </div>
      ) : (
        <p className="text-[15px] text-faint sm:text-[12px]">
          Nenhum certificado importado: as notas fiscais não são geradas.
        </p>
      )}
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-file`} className="block text-[15px] font-semibold text-mid sm:text-[13px]">
          {info ? 'Trocar certificado (.pfx)' : 'Certificado A1 (.pfx ou .p12)'}
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".pfx,.p12,application/x-pkcs12"
          onChange={e => setFile(e.target.files?.[0] ?? null)}
          className="text-[15px] text-ink file:mr-3 file:min-h-10 file:rounded-full file:border file:border-mist file:bg-paper file:px-4 file:text-[15px] file:font-semibold sm:text-[13px] sm:file:text-[12px]"
        />
        <label htmlFor={`${id}-pass`} className="block text-[15px] font-semibold text-mid sm:text-[13px]">
          Senha do certificado
        </label>
        <input
          id={`${id}-pass`}
          type="password"
          autoComplete="off"
          value={password}
          onChange={e => setPassword(e.target.value)}
          className="panel-input"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !file || !password}
            onClick={upload}
            className="min-h-10 rounded-full bg-ink px-4 text-[15px] font-semibold text-paper disabled:opacity-50 sm:text-[12px]"
          >
            {busy ? 'Conferindo…' : 'Importar certificado'}
          </button>
          {info && (
            <button
              type="button"
              disabled={busy}
              onClick={remove}
              className="min-h-10 px-3 text-[15px] font-semibold text-red-700 disabled:opacity-50 sm:text-[12px]"
            >
              Remover
            </button>
          )}
        </div>
      </div>
      {msg && (
        <p
          role="status"
          className={`text-[15px] font-semibold sm:text-[12px] ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
