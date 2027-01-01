'use client';
import { useEffect, useId, useRef, useState } from 'react';

import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { formatDate } from '@/lib/utils/format';

interface Summary {
  email: string;
  tokenMonth: string | null;
  lastSentAt: number | null;
  filledMonth: string | null;
  filledAt: number | null;
  history: Array<{ month: string; ibs: string; cbs: string; at: number }>;
}
const data = (ms: number) => formatDate(ms);
const formatMonth = (m: string) => {
  const [y, mm] = m.split('-');
  return `${mm}/${y}`;
};

/**
 * E-mail da contabilidade para as alíquotas do IBS e da CBS (só admin): o
 * site manda o link todo começo de mês e ela digita as duas. Mostra o último
 * envio e as últimas respostas.
 */
export function NfeAccounting({ user }: { user: { getIdToken: () => Promise<string> } | null }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Voltar para a tela relê o e-mail salvo: não apaga o que está sendo digitado.
  const typing = useRef(false);
  const id = useId();

  async function api(body?: object) {
    const { res, data: d } = await callApi<Summary>(
      '/api/painel/nfe/contabilidade',
      body ? { method: 'POST', body } : undefined,
    );
    if (!res.ok) throw new Error(d.error ?? 'Não foi possível falar com o servidor.');
    return d as Summary;
  }

  useEffect(() => {
    if (!user) return;
    api()
      .then(r => {
        setSummary(r);
        if (!typing.current) setEmail(r.email);
      })
      .catch(err => setMsg({ ok: false, text: userMessage(err) }));
  }, [user, attempt]);

  async function run(body: object, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(body);
      setSummary(r);
      typing.current = false;
      setEmail(r.email);
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: userMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const changed = summary !== null && email.trim().toLowerCase() !== summary.email;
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
        onChange={e => {
          typing.current = true;
          setEmail(e.target.value);
        }}
        placeholder="fiscal@contabilidade.com.br"
        disabled={!summary}
        className="panel-input"
      />
      <p className="text-[15px] text-faint sm:text-[12px]">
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
          disabled={busy || changed || !summary?.email}
          onClick={() => run({ enviar: true }, 'Link enviado para a contabilidade.')}
          className="border border-mist min-h-10 rounded-full px-4 text-[15px] font-semibold text-ink disabled:opacity-50 sm:text-[12px]"
        >
          Mandar o link agora
        </button>
      </div>
      {summary && (
        <div className="text-sm text-mid sm:text-[12px]">
          {summary.lastSentAt && (
            <p>
              Último link: {data(summary.lastSentAt)}
              {summary.tokenMonth ? `, alíquotas de ${formatMonth(summary.tokenMonth)}` : ''}.
            </p>
          )}
          {summary.history.length > 0 && (
            <ul className="mt-1">
              {summary.history.map(h => (
                <li key={h.at}>
                  {formatMonth(h.month)}: IBS {h.ibs}% · CBS {h.cbs}% (informado em {data(h.at)})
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
      {!summary && msg && (
        <button
          type="button"
          onClick={() => {
            setMsg(null);
            setAttempt(n => n + 1);
          }}
          className="border border-mist min-h-10 self-start rounded-full px-4 text-[15px] font-semibold text-ink sm:text-[12px]"
        >
          Tentar de novo
        </button>
      )}
    </div>
  );
}
