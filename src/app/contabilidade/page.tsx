'use client';
import { useEffect, useId, useRef, useState } from 'react';

interface Info {
  mes: string;
  ibs: string;
  cbs: string;
  preenchido: boolean;
}
type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'erro'; texto: string }
  | { tipo: 'form'; info: Info }
  | { tipo: 'ok'; mes: string; ibs: string; cbs: string };

const RATE = /^\d{1,2}([.,]\d{1,4})?$/;

async function api(body: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch('/api/nfe/aliquotas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

/**
 * Tela da contabilidade: abre pelo link do e-mail (o segredo vem depois do
 * #, nunca vai para o servidor na URL), mostra o mês e as alíquotas atuais
 * já preenchidas. Digitar as duas e salvar; nada mais.
 */
export default function ContabilidadePage() {
  const token = useRef('');
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [ibs, setIbs] = useState('');
  const [cbs, setCbs] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const id = useId();

  useEffect(() => {
    // Abrir outro link na mesma aba só troca o # (não recarrega a página).
    const reload = () => window.location.reload();
    window.addEventListener('hashchange', reload);
    const t = new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';
    token.current = t;
    (t ? api({ t }) : Promise.resolve(null))
      .then(r => {
        if (!r) {
          setEstado({ tipo: 'erro', texto: 'Abra esta página pelo link do e-mail.' });
          return;
        }
        const { ok, data } = r;
        if (!ok) {
          setEstado({
            tipo: 'erro',
            texto: String(data.error ?? 'Não foi possível abrir. Tente de novo em instantes.'),
          });
          return;
        }
        const info = data as unknown as Info;
        setIbs(info.ibs);
        setCbs(info.cbs);
        setEstado({ tipo: 'form', info });
      })
      .catch(() => setEstado({ tipo: 'erro', texto: 'Sem conexão. Tente de novo em instantes.' }));
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!RATE.test(ibs.trim()) || !RATE.test(cbs.trim())) {
      setErro('Use números com até 4 casas depois da vírgula, por exemplo 1,2345. Se não houver, use 0.');
      return;
    }
    setBusy(true);
    setErro('');
    try {
      const { ok, data } = await api({ t: token.current, ibs: ibs.trim(), cbs: cbs.trim() });
      if (!ok) {
        setErro(String(data.error ?? 'Não foi possível salvar. Tente de novo.'));
        return;
      }
      setEstado({ tipo: 'ok', mes: String(data.mes), ibs: String(data.ibs), cbs: String(data.cbs) });
    } catch {
      setErro('Sem conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  const input =
    'w-full min-h-12 rounded-xl border border-mist bg-white px-4 text-[18px] text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-ink';

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <p className="text-[13px] font-semibold text-mid">Mikma Lençóis · Nota fiscal</p>
      {estado.tipo === 'carregando' && <p className="mt-6 text-[15px] text-mid">Carregando…</p>}
      {estado.tipo === 'erro' && (
        <p role="alert" className="mt-6 text-[15px] text-ink">
          {estado.texto}
        </p>
      )}
      {estado.tipo === 'ok' && (
        <div role="status" className="mt-6">
          <h1 className="text-[24px] font-semibold text-ink">Pronto, obrigado!</h1>
          <p className="mt-3 text-[15px] text-mid">
            As notas de {estado.mes} saem com IBS {estado.ibs}% e CBS {estado.cbs}%.
          </p>
          <p className="mt-3 text-[13px] text-faint">Errou algum número? Abra o mesmo link de novo e corrija.</p>
        </div>
      )}
      {estado.tipo === 'form' && (
        <form onSubmit={salvar} className="mt-4 flex flex-col gap-5">
          <div>
            <h1 className="text-[24px] font-semibold text-ink">Alíquotas de {estado.info.mes}</h1>
            <p className="mt-2 text-[14px] text-mid">
              Alíquotas efetivas do IBS e da CBS do Simples Nacional, em %, as mesmas da apuração do DAS do mês.
            </p>
            {estado.info.preenchido && (
              <p className="mt-2 text-[13px] font-semibold text-emerald-700">
                Este mês já foi informado. Pode corrigir abaixo.
              </p>
            )}
            {!estado.info.preenchido && (estado.info.ibs || estado.info.cbs) && (
              <p className="mt-2 text-[13px] text-faint">
                Os campos vêm com as do mês passado. Se não mudaram, é só salvar.
              </p>
            )}
          </div>
          <label htmlFor={`${id}-cbs`} className="flex flex-col gap-1.5 text-[14px] font-semibold text-ink">
            CBS (%)
            <input
              id={`${id}-cbs`}
              className={input}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,0000"
              maxLength={7}
              value={cbs}
              onChange={e => setCbs(e.target.value)}
              required
            />
          </label>
          <label htmlFor={`${id}-ibs`} className="flex flex-col gap-1.5 text-[14px] font-semibold text-ink">
            IBS (%)
            <input
              id={`${id}-ibs`}
              className={input}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,0000"
              maxLength={7}
              value={ibs}
              onChange={e => setIbs(e.target.value)}
              required
            />
          </label>
          {erro && (
            <p role="alert" className="text-[14px] font-semibold text-red-700">
              {erro}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-12 rounded-full bg-ink text-[15px] font-semibold text-paper disabled:opacity-50"
          >
            {busy ? 'Salvando…' : 'Salvar'}
          </button>
        </form>
      )}
    </div>
  );
}
