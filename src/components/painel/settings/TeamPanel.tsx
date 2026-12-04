'use client';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import { Card, Info } from '@/components/painel/settings/fields';

/* ── Equipe (admin only) ──────────────────────────────────────────────────
 * Promove/revoga acesso ao painel pra contas que já existem (já fizeram
 * login/cadastro no site pelo menos uma vez). A autorização de verdade é
 * sempre checada no servidor via custom claim, esta tela é só a interface.
 */
type TeamMember = { uid: string; email: string; displayName: string | null; role: 'seller' | 'admin' };
type SearchUser = { uid: string; email: string | null; displayName: string | null; photoURL: string | null; role: string };

export function TeamPanel() {
  const { user } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<SearchUser | null>(null);
  const [role, setRole] = useState<'seller' | 'admin'>('seller');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function authFetch(path: string, init?: RequestInit) {
    const token = await user!.getIdToken();
    return fetch(path, {
      ...init,
      headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
  }

  async function load() {
    setLoading(true);
    try {
      const res = await authFetch('/api/painel/team');
      const data = await res.json();
      if (res.ok) setMembers(data.members ?? []);
    } finally {
      setLoading(false);
    }
  }

  // Lista da equipe ao abrir a aba.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  // Busca com debounce, só dispara 300ms depois que a pessoa para de digitar
  useEffect(() => {
    // Abaixo de 2 letras a lista nem aparece (e escolher alguém já limpa a seleção no onChange).
    if (query.trim().length < 2) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await authFetch(`/api/painel/team/users?q=${encodeURIComponent(query.trim())}`);
        const data = await res.json();
        if (res.ok) setResults(data.users ?? []);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!selected?.email) { setError('Escolha alguém da lista de busca.'); return; }
    setError('');
    setBusy(true);
    try {
      const res = await authFetch('/api/painel/team', { method: 'POST', body: JSON.stringify({ email: selected.email, role }) });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Erro ao adicionar'); return; }
      setQuery('');
      setSelected(null);
      setResults([]);
      setRole('seller');
      await load();
    } catch {
      setError('Erro de conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(uid: string) {
    const { confirmed } = await confirmDialog({
      message: 'Remover o acesso dessa pessoa ao painel?',
      detail: 'Ela deixa de conseguir entrar no painel. Dá pra convidar de novo depois.',
      confirmLabel: 'Remover acesso',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      const res = await authFetch('/api/painel/team', { method: 'DELETE', body: JSON.stringify({ uid }) });
      // Antes ignorava a resposta: "não pode remover o próprio acesso" ou
      // pessoa não encontrada não mostravam nada.
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? 'Não foi possível remover. Tente de novo.');
        return;
      }
      await load();
    } catch {
      setError('Erro de conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  const memberUids = new Set(members.map(m => m.uid));

  return (
    <>
      <Card icon="shield" title="Adicionar à equipe" desc="Busque por nome ou e-mail entre as contas que já existem no site, não precisa digitar o e-mail inteiro certinho.">
        <Info>Só admins conseguem gerenciar a equipe. Sellers têm acesso ao painel, mas não podem adicionar ou remover outras pessoas, assim uma conta de seller comprometida não vira uma porta pra criar acessos ilimitados.</Info>
        <form onSubmit={handleAdd} className="flex flex-col gap-3">
          <div className="relative flex flex-col gap-1.5">
            <label htmlFor="config-buscar-pessoa" className="text-[13px] font-bold tracking-wide text-mid uppercase">Buscar pessoa</label>
            <input
              id="config-buscar-pessoa"
              value={selected ? (selected.displayName || selected.email || '') : query}
              onChange={e => { setQuery(e.target.value); setSelected(null); }}
              placeholder="Nome ou e-mail…"
              className="border border-mist bg-white rounded-xl px-3 py-2.5 text-[13px] outline-none focus:border-clay-l dark:bg-warm"
            />
            {!selected && query.trim().length >= 2 && (
              <div className="border border-mist bg-white max-h-64 overflow-y-auto rounded-xl shadow-sm dark:bg-warm">
                {searching ? (
                  <p className="px-3 py-2.5 text-[12px] text-faint">Buscando…</p>
                ) : results.length === 0 ? (
                  <p className="px-3 py-2.5 text-[12px] text-faint">Ninguém encontrado com esse nome/e-mail.</p>
                ) : results.map(u => (
                  <button type="button" key={u.uid} onClick={() => setSelected(u)}
                    className="flex w-full items-center justify-between gap-2 border-b border-warm px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-warm">
                    <span>
                      <span className="block text-[13px] font-semibold text-ink">{u.displayName || u.email}</span>
                      <span className="block text-[11px] text-faint">{u.email}</span>
                    </span>
                    {memberUids.has(u.uid) ? (
                      <span className="shrink-0 text-[10px] font-bold text-clay uppercase">já é {u.role === 'admin' ? 'admin' : 'seller'}</span>
                    ) : (
                      <span className="shrink-0 text-[10px] text-faint uppercase">{u.role === 'buyer' ? 'cliente' : u.role}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label id="config-nivel-label" className="text-[13px] font-bold tracking-wide text-mid uppercase">Nível de acesso</label>
            <div role="group" aria-labelledby="config-nivel-label" className="flex gap-2">
              {(['seller', 'admin'] as const).map(r => (
                <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)}
                  className={`border flex-1 py-2.5 text-[12px] font-semibold transition-colors ${ role === r ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:bg-warm' } rounded-xl`}>
                  {r === 'seller' ? 'Seller (gerencia loja)' : 'Admin (gerencia loja + equipe)'}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-[12px] text-red-600">{error}</p>}
          <button type="submit" disabled={busy || !selected}
            className="bg-clay-l py-3 text-[13px] font-semibold text-paper transition-colors hover:bg-clay disabled:opacity-50">
            {busy ? 'Adicionando…' : selected ? `Adicionar ${selected.displayName || selected.email}` : 'Escolha alguém acima'}
          </button>
        </form>
      </Card>

      <Card icon="shield" title="Quem tem acesso hoje" desc="Sellers e admins ativos no painel">
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true" aria-label="Carregando">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-12 !rounded-lg" />)}</div>
        ) : members.length === 0 ? (
          <p className="text-[13px] text-faint">Ninguém além de você ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {members.map(m => (
              <div key={m.uid} className="border border-mist flex items-center justify-between rounded-xl px-3 py-2.5">
                <div>
                  <p className="text-[13px] font-semibold text-ink">{m.displayName || m.email}</p>
                  <p className="text-[11px] text-faint">{m.email} · {m.role === 'admin' ? 'Admin' : 'Seller'}</p>
                </div>
                {m.uid !== user?.uid && (
                  <button onClick={() => handleRemove(m.uid)} disabled={busy}
                    className="text-[11px] text-faint transition-colors hover:text-red-500 disabled:opacity-50">
                    Remover
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
