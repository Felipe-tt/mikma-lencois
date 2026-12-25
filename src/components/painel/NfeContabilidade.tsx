'use client';
import { useEffect, useId, useState } from 'react';

import { callApi } from '@/lib/platform/callApi';
import { formatDate } from '@/lib/utils/format';

interface Resumo {
  email: string;
  tokenMonth: string | null;
  lastSentAt: number | null;
  filledMonth: string | null;
  filledAt: number | null;
  history: Array<{ month: string; ibs: string; cbs: string; at: number }>;
}
const data = (ms: number) => formatDate(ms);
const mes = (m: string) => {
  const [y, mm] = m.split('-');
  return `${mm}/${y}`;
};

/**
 * E-mail da contabilidade para as alíquotas do IBS e da CBS (só admin): o
 * site manda o link todo começo de mês e ela digita as duas. Mostra o último
 * envio e as últimas respostas.
 */
export function NfeContabilidade({ user }: { user: { getIdToken: () => Promise<string> } | null }) {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useId();

  async function api(body?: object) {
    const { res, data: d } = await callApi<Resumo>(
      '/api/painel/nfe/contabilidade',
      body ? { method: 'POST', body } : undefined,
    );
    if (!res.ok) throw new Error(d.error ?? 'Não foi possível falar com o servidor.');
    return d as Resumo;
  }

  useEffect(() => {
    if (!user) return;
    api()
      .then(r => {
        setResumo(r);
        setEmail(r.email);
      })
      .catch((err: Error) => setMsg({ ok: false, text: err.message }));
  }, [user]);

  async function run(body: object, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(body);
      setResumo(r);
      setEmail(r.email);
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const changed = resumo !== null && email.trim().toLowerCase() !== resumo.email;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${id}-email`} className="block text-[15px] font-semibold text-mid sm:text-[13px]">
        E-mail da contabilidade
      </label>
      <input
        id={`${id}-email`}
        type="email"
        autoComplete="off"
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="fiscal@contabilidade.com.br"
        disabled={!resumo}
        className="panel-input"
      />
      <p className="text-[13px] text-faint sm:text-[12px]">
        Todo dia 1º o site manda para este e-mail um link para digitar as alíquotas do mês (lembra nos dias 5 e 10).
        Elas entram sozinhas aqui embaixo. Sem resposta, as notas seguem com as do mês anterior.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !changed}
          onClick={() =>
            run({ email: email.trim() }, email.trim() ? 'E-mail salvo.' : 'E-mail removido: o site para de mandar.')
          }
          className="min-h-10 rounded-full bg-ink px-4 text-[15px] font-semibold text-paper disabled:opacity-50 sm:text-[12px]"
        >
          Salvar e-mail
        </button>
        <button
          type="button"
          disabled={busy || changed || !resumo?.email}
          onClick={() => run({ enviar: true }, 'Link enviado para a contabilidade.')}
          className="border border-mist min-h-10 rounded-full px-4 text-[15px] font-semibold text-ink disabled:opacity-50 sm:text-[12px]"
        >
          Mandar o link agora
        </button>
      </div>
      {resumo && (
        <div className="text-[13px] text-mid sm:text-[12px]">
          {resumo.lastSentAt && (
            <p>
              Último link: {data(resumo.lastSentAt)}
              {resumo.tokenMonth ? `, alíquotas de ${mes(resumo.tokenMonth)}` : ''}.
            </p>
          )}
          {resumo.history.length > 0 && (
            <ul className="mt-1">
              {resumo.history.map(h => (
                <li key={h.at}>
                  {mes(h.month)}: IBS {h.ibs}% · CBS {h.cbs}% (informado em {data(h.at)})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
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
