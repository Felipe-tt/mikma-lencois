'use client';
import React, { useEffect, useState } from 'react';

import { Info } from '@/components/panel/settings/SettingsFields';
import { useAuth } from '@/components/providers/AuthContext';
import { Card } from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconShield } from '@/components/ui/Icon';
import { callApi } from '@/lib/platform/callApi';

/* ── Equipe (admin only) ──────────────────────────────────────────────────
 * Promove/revoga acesso ao painel pra contas que já existem (já fizeram
 * login/cadastro no site pelo menos uma vez). A autorização de verdade é
 * sempre checada no servidor via custom claim, esta tela é só a interface.
 */
interface TeamMember {
  uid: string;
  email: string;
  displayName: string | null;
  role: 'seller' | 'admin';
}
interface SearchUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  role: string;
}

export function TeamPanel() {
  const { user } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState<SearchUser | null>(null);
  const [role, setRole] = useState<'seller' | 'admin'>('seller');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setLoadFailed(false);
    try {
      const { res, data } = await callApi<{ members: TeamMember[] }>('/api/painel/team');
      if (res.ok) setMembers(data.members ?? []);
      else setLoadFailed(true);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  // Lista da equipe ao abrir a aba.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega a equipe do servidor
    load();
  }, []);

  // Busca com debounce, só dispara 300ms depois que a pessoa para de digitar
  useEffect(() => {
    // Abaixo de 2 letras a lista nem aparece (e escolher alguém já limpa a seleção no onChange).
    if (query.trim().length < 2) return;
    const t = setTimeout(async () => {
      setSearching(true);
      setSearchFailed(false);
      try {
        const { res, data } = await callApi<{ users: SearchUser[] }>(
          `/api/painel/team/users?q=${encodeURIComponent(query.trim())}`,
        );
        if (res.ok) setResults(data.users ?? []);
        else setSearchFailed(true);
      } catch {
        setSearchFailed(true);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!selected?.email) {
      setError('Escolha alguém da lista de busca.');
      return;
    }
    const who = selected.displayName || selected.email;
    if (selected.role === 'admin' && role === 'seller') {
      const { confirmed } = await confirmDialog({
        message: `${who} já é admin. Mudar para vendedor?`,
        detail: 'A pessoa deixa de gerenciar a equipe e precisa entrar de novo.',
        confirmLabel: 'Mudar para vendedor',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setError('');
    setBusy(true);
    try {
      const { res, data } = await callApi('/api/painel/team', {
        method: 'POST',
        body: { email: selected.email, role },
      });
      if (!res.ok) {
        setError(data.error ?? 'Erro ao adicionar');
        return;
      }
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
      const { res, data } = await callApi('/api/painel/team', { method: 'DELETE', body: { uid } });
      // Antes ignorava a resposta: "não pode remover o próprio acesso" ou
      // pessoa não encontrada não mostravam nada.
      if (!res.ok) {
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
      <Card
        variant="painel"
        icon={IconShield}
        title="Adicionar à equipe"
        desc="Busque por nome ou e-mail entre as contas que já existem no site, não precisa digitar o e-mail inteiro certinho."
      >
        <Info>
          Só admins conseguem gerenciar a equipe. Vendedores têm acesso ao painel, mas não podem adicionar ou remover
          outras pessoas.
        </Info>
        <form onSubmit={handleAdd} className="flex flex-col gap-3">
          <div className="relative flex flex-col gap-1.5">
            <label htmlFor="config-buscar-pessoa" className="text-[15px] font-bold text-mid sm:text-[13px]">
              Buscar pessoa
            </label>
            <input
              id="config-buscar-pessoa"
              value={selected ? selected.displayName || selected.email || '' : query}
              onChange={e => {
                setQuery(e.target.value);
                setSelected(null);
              }}
              placeholder="Nome ou e-mail…"
              className="border border-mist bg-white rounded-xl px-3 py-2.5 text-[15px] outline-none focus:border-clay-l sm:text-[13px] dark:bg-warm"
            />
            {!selected && query.trim().length >= 2 && (
              <div className="border border-mist bg-white max-h-64 overflow-y-auto rounded-xl shadow-sm dark:bg-warm">
                {searching ? (
                  <p className="px-3 py-2.5 text-[15px] text-faint sm:text-[12px]">Buscando…</p>
                ) : searchFailed ? (
                  <p role="alert" className="px-3 py-2.5 text-[15px] text-red-700 sm:text-[12px] dark:text-red-400">
                    Não deu para procurar agora. Confira a internet e digite de novo.
                  </p>
                ) : results.length === 0 ? (
                  <p className="px-3 py-2.5 text-[15px] text-faint sm:text-[12px]">
                    Ninguém encontrado com esse nome/e-mail.
                  </p>
                ) : (
                  results.map(u => (
                    <button
                      type="button"
                      key={u.uid}
                      onClick={() => {
                        setSelected(u);
                        setRole(u.role === 'admin' ? 'admin' : 'seller');
                      }}
                      className="flex w-full items-center justify-between gap-2 border-b border-warm px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-warm"
                    >
                      <span>
                        <span className="block text-[15px] font-semibold text-ink sm:text-[13px]">
                          {u.displayName || u.email}
                        </span>
                        <span className="block text-sm text-faint sm:text-[12px]">{u.email}</span>
                      </span>
                      {memberUids.has(u.uid) ? (
                        <span className="shrink-0 text-sm font-bold text-clay sm:text-[12px]">
                          já é {u.role === 'admin' ? 'admin' : 'vendedor'}
                        </span>
                      ) : (
                        <span className="shrink-0 text-sm text-faint sm:text-[12px]">
                          {u.role === 'buyer' ? 'cliente' : u.role}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label id="config-nivel-label" className="text-[15px] font-bold text-mid sm:text-[13px]">
              Nível de acesso
            </label>
            <div role="group" aria-labelledby="config-nivel-label" className="flex gap-2">
              {(['seller', 'admin'] as const).map(r => (
                <button
                  type="button"
                  key={r}
                  aria-pressed={role === r}
                  onClick={() => setRole(r)}
                  className={`border flex-1 py-2.5 text-[15px] font-semibold transition-colors sm:text-[12px] ${role === r ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:bg-warm'} rounded-xl`}
                >
                  {r === 'seller' ? 'Vendedor (gerencia loja)' : 'Admin (gerencia loja + equipe)'}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-[15px] text-red-600 sm:text-[12px]">{error}</p>}
          <button
            type="submit"
            disabled={busy || !selected}
            className="bg-clay py-3 text-[15px] font-semibold text-paper transition-colors hover:bg-clay-d disabled:opacity-50 sm:text-[13px]"
          >
            {busy
              ? 'Adicionando…'
              : selected
                ? `Adicionar ${selected.displayName || selected.email}`
                : 'Escolha alguém acima'}
          </button>
        </form>
      </Card>

      <Card variant="painel" icon={IconShield} title="Quem tem acesso hoje" desc="Vendedores e admins ativos no painel">
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <span className="sr-only">Carregando</span>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="skeleton h-12 !rounded-lg" />
            ))}
          </div>
        ) : loadFailed ? (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p className="text-[15px] text-ink sm:text-[13px]">Não deu para carregar a equipe. Confira a internet.</p>
            <button
              type="button"
              onClick={() => load()}
              className="border border-mist min-h-12 rounded-full px-5 text-[15px] font-semibold text-ink hover:bg-warm sm:min-h-10 sm:text-[13px]"
            >
              Tentar de novo
            </button>
          </div>
        ) : members.length === 0 ? (
          <p className="text-[15px] text-faint sm:text-[13px]">Ninguém além de você ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {members.map(m => (
              <div key={m.uid} className="border border-mist flex items-center justify-between rounded-xl px-3 py-2.5">
                <div>
                  <p className="text-[15px] font-semibold text-ink sm:text-[13px]">{m.displayName || m.email}</p>
                  <p className="text-[15px] text-faint sm:text-[12px]">
                    {m.email} · {m.role === 'admin' ? 'Admin' : 'Seller'}
                  </p>
                </div>
                {m.uid !== user?.uid && (
                  <button
                    onClick={() => handleRemove(m.uid)}
                    disabled={busy}
                    className="text-[15px] text-faint transition-colors hover:text-red-500 disabled:opacity-50 sm:text-[12px]"
                  >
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
