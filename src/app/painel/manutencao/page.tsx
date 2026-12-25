'use client';
import { collection, limit, onSnapshot, orderBy, query, doc } from 'firebase/firestore';
import { useEffect, useState, useCallback } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconCheck } from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { formatDateTime } from '@/lib/utils/format';

interface QueueEntry {
  id: string;
  ip: string;
  uid?: string;
  email?: string;
  displayName?: string;
  released: boolean;
  enteredAt: string;
  releasedAt?: string;
  releasedBy?: string;
  userAgent?: string;
  referer?: string;
  acceptLanguage?: string;
  requestedPath?: string;
  method?: string;
  platform?: string;
  isMobile?: string;
  isBot?: boolean;
}

interface Status {
  active: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export default function MaintenancePage() {
  const { user } = useAuth();
  const [status, setStatus] = useState<Status>({ active: false });
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [releasing, setReleasing] = useState<string | null>(null);
  const [tab, setTab] = useState<'ips' | 'users'>('ips');

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const { res, data } = await callApi<{ status: Status; queue: QueueEntry[] }>('/api/maintenance');
      if (res.ok) {
        setStatus(data.status as Status);
        setQueue(data.queue ?? []);
      }
    } catch {
      // network error, show empty state instead of stuck skeleton
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Carga inicial via API (já autenticada/verificada no backend)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial do servidor
    load();
  }, [load]);

  // Realtime listeners, only set up after initial load succeeds
  useEffect(() => {
    const unsubStatus = onSnapshot(
      doc(db, 'maintenance', 'status'),
      snap => {
        if (snap.exists()) setStatus(snap.data() as Status);
      },
      err => console.warn('maintenance/status listener:', err.code),
    );

    const unsubQueue = onSnapshot(
      query(collection(db, 'maintenance_queue'), orderBy('enteredAt', 'desc'), limit(200)),
      snap => {
        setQueue(snap.docs.map(d => ({ id: d.id, ...d.data() })) as QueueEntry[]);
      },
      err => console.warn('maintenance_queue listener:', err.code),
    );

    return () => {
      unsubStatus();
      unsubQueue();
    };
  }, []);

  // Toda ação confere a resposta: antes a tela marcava "liberado" mesmo
  // com a API falhando, e um erro de rede deixava o botão travado.
  const [actionError, setActionError] = useState('');

  async function post(body: Record<string, unknown>) {
    const { res, data } = await callApi<{ active: boolean }>('/api/maintenance', { method: 'POST', body });
    if (!res.ok) throw new Error(data.error ?? 'Não foi possível concluir. Tente de novo.');
    return data;
  }

  const toggle = async () => {
    // Ligar tira a loja do ar pra todo mundo: pede confirmação.
    const turningOn = !status.active;
    const { confirmed } = await confirmDialog(
      turningOn
        ? {
            message: 'Colocar a loja em manutenção?',
            detail: 'Os clientes deixam de acessar o site até você desligar. Pedidos em andamento não são afetados.',
            confirmLabel: 'Ligar manutenção',
            variant: 'danger',
          }
        : {
            message: 'Reabrir a loja?',
            detail: 'O site volta a ficar acessível para todos.',
            confirmLabel: 'Reabrir loja',
          },
    );
    if (!confirmed) return;
    setToggling(true);
    setActionError('');
    try {
      const data = await post({ action: 'toggle', active: turningOn });
      setStatus(s => ({ ...s, active: !!data.active }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível alterar a manutenção.');
    } finally {
      setToggling(false);
    }
  };

  const releaseEntry = async (entry: QueueEntry) => {
    const key = entry.uid ?? entry.ip;
    setReleasing(key);
    setActionError('');
    try {
      await post({ action: 'release', ip: entry.ip, uid: entry.uid });
      setQueue(q => q.map(e => (e.id === entry.id ? { ...e, released: true } : e)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível liberar o acesso.');
    } finally {
      setReleasing(null);
    }
  };

  const releaseAll = async () => {
    setActionError('');
    try {
      await post({ action: 'release_all' });
      setQueue(q => q.map(e => ({ ...e, released: true })));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível liberar todos.');
    }
  };

  const clearQueue = async () => {
    const { confirmed } = await confirmDialog({
      message: 'Limpar toda a fila?',
      detail: 'Todos os registros de visitantes serão removidos permanentemente.',
      confirmLabel: 'Limpar fila',
      variant: 'danger',
    });
    if (!confirmed) return;
    setActionError('');
    try {
      await post({ action: 'clear_queue' });
      setQueue([]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível limpar a fila.');
    }
  };

  // Bots/crawlers não entram na fila de IPs visível pro admin, não são
  // visitantes reais aguardando acesso.
  const ipEntries = queue.filter(e => !e.uid && !e.isBot);
  const userEntries = queue.filter(e => !!e.uid);
  const waiting = queue.filter(e => !e.released && !e.isBot);
  // Robôs não contam em nenhum dos dois: antes cada robô parado na fila
  // aparecia como "liberado".
  const releasedCount = queue.filter(e => e.released && !e.isBot).length;

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3].map(i => (
          <div key={i} className="skeleton border border-mist h-12 rounded-xl" />
        ))}
      </div>
    );
  }

  const currentList = tab === 'ips' ? ipEntries : userEntries;

  return (
    <div className="mx-auto max-w-6xl">
      {actionError && (
        <div
          role="alert"
          className="border mb-4 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-700 sm:text-[12px]"
        >
          {actionError}
        </div>
      )}
      <div className="mb-7">
        <h1 className="font-display text-2xl font-normal text-ink">Manutenção</h1>
      </div>

      {/* Toggle */}
      <div
        className={`border mb-6 rounded-2xl p-6 ${status.active ? 'border-amber-300 bg-amber-50' : 'border-mist bg-white dark:bg-warm'}`}
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="mb-0.5 text-[15px] font-bold text-ink sm:text-[14px]">
              {status.active ? 'Site em manutenção' : 'Site online'}
            </p>
            <p className="text-[13px] text-faint sm:text-[12px]">
              {status.active
                ? 'Visitantes são redirecionados para a página de manutenção.'
                : 'O site está acessível normalmente para todos.'}
            </p>
            {status.updatedBy && (
              <p className="mt-1 text-[13px] text-faint sm:text-[12px]">
                Alterado por {status.updatedBy}
                {status.updatedAt ? ` · ${formatDateTime(status.updatedAt)}` : ''}
              </p>
            )}
          </div>
          <button
            onClick={toggle}
            disabled={toggling}
            className={`shrink-0 rounded-xl px-5 py-2.5 text-[15px] font-semibold transition-colors disabled:opacity-50 sm:text-[13px] ${
              status.active
                ? 'bg-green-600 text-white hover:bg-green-700'
                : 'bg-amber-700 text-white hover:bg-amber-800'
            }`}
          >
            {toggling ? '…' : status.active ? 'Reativar site' : 'Ativar manutenção'}
          </button>
        </div>
      </div>

      {/* Queue */}
      <div className="border border-mist bg-white overflow-hidden rounded-xl dark:bg-warm">
        <div className="border-mist bg-paper border-b px-5 py-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="text-[15px] font-bold text-ink sm:text-[13px]">Fila de visitantes</p>
              <p className="mt-0.5 text-[13px] text-faint sm:text-[12px]">
                {waiting.length} aguardando · {releasedCount} liberados
              </p>
            </div>
            <div className="flex gap-2">
              {waiting.length > 0 && (
                <button
                  onClick={releaseAll}
                  className="rounded-lg bg-ink px-3 py-1.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 sm:text-[12px]"
                >
                  Liberar todos
                </button>
              )}
              {queue.length > 0 && (
                <button
                  onClick={clearQueue}
                  className="border border-mist rounded-xl px-3 py-1.5 text-[15px] font-semibold text-mid transition-colors hover:bg-warm sm:text-[12px]"
                >
                  Limpar fila
                </button>
              )}
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-2">
            {(['ips', 'users'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 text-[15px] font-semibold transition-colors sm:text-[12px] ${tab === t ? 'bg-ink text-paper' : 'border border-mist text-mid hover:bg-warm'} rounded-lg`}
              >
                {t === 'ips' ? `IPs (${ipEntries.length})` : `Usuários (${userEntries.length})`}
              </button>
            ))}
          </div>
        </div>

        {currentList.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-[15px] text-faint sm:text-[13px]">
              {tab === 'ips' ? 'Nenhum IP na fila.' : 'Nenhum usuário logado na fila.'}
            </p>
            <p className="mt-1 text-[13px] text-faint sm:text-[12px]">
              Quando o site estiver em manutenção, os visitantes aparecerão aqui.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-mist">
            {currentList.map(entry => {
              const device = entry.isMobile === '?1' ? 'Celular' : entry.isMobile === '?0' ? 'Computador' : '';
              return (
                <div key={entry.id} className="flex items-start justify-between gap-4 px-5 py-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entry.released ? 'bg-green-400' : 'bg-amber-400'}`}
                    />
                    <div className="min-w-0 flex-1">
                      {entry.uid ? (
                        <>
                          <p className="truncate text-[15px] font-semibold text-ink sm:text-[13px]">
                            {entry.displayName || 'Usuário sem nome'}
                          </p>
                          <p className="truncate text-[15px] text-faint sm:text-[12px]">{entry.email}</p>
                        </>
                      ) : (
                        <p className="truncate font-mono text-[15px] text-ink sm:text-[13px]">{entry.ip}</p>
                      )}

                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                        {entry.uid && (
                          <span className="font-mono text-[13px] text-faint sm:text-[12px]">{entry.ip}</span>
                        )}
                        {device && <span className="text-[13px] text-faint sm:text-[12px]">{device}</span>}
                        {entry.platform && (
                          <span className="text-[13px] text-faint sm:text-[12px]">{entry.platform}</span>
                        )}
                      </div>

                      {entry.requestedPath && (
                        <p className="mt-0.5 truncate text-[13px] text-faint sm:text-[12px]">
                          Tentou acessar: <span className="font-mono">{entry.requestedPath}</span>
                        </p>
                      )}

                      <p className="mt-0.5 text-[13px] text-faint sm:text-[12px]">
                        Entrou: {formatDateTime(entry.enteredAt)}
                        {entry.released && entry.releasedAt && (
                          <span> · Liberado: {formatDateTime(entry.releasedAt)}</span>
                        )}
                      </p>

                      {entry.userAgent && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[15px] text-faint select-none sm:text-[12px]">
                            Mais detalhes
                          </summary>
                          <div className="border-mist mt-1 space-y-0.5 border-l pl-2 text-[13px] text-faint sm:text-[12px]">
                            <p className="break-all">
                              <strong>User-Agent:</strong> {entry.userAgent}
                            </p>
                            {entry.referer && (
                              <p className="break-all">
                                <strong>Veio de:</strong> {entry.referer}
                              </p>
                            )}
                            {entry.acceptLanguage && (
                              <p>
                                <strong>Idioma:</strong> {entry.acceptLanguage}
                              </p>
                            )}
                          </div>
                        </details>
                      )}
                    </div>
                  </div>
                  {!entry.released ? (
                    <button
                      onClick={() => releaseEntry(entry)}
                      disabled={releasing === (entry.uid ?? entry.ip)}
                      className="shrink-0 rounded-lg bg-ink px-3 py-1 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[12px]"
                    >
                      {releasing === (entry.uid ?? entry.ip) ? '…' : 'Liberar'}
                    </button>
                  ) : (
                    <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-green-700 sm:text-[12px]">
                      <IconCheck size={10} />
                      Liberado
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
