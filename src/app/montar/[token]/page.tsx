'use client';
import { doc, onSnapshot } from 'firebase/firestore';
import { use, useEffect, useMemo, useState } from 'react';

import { BuildSkeleton } from '@/components/cart/BuildSkeleton';
import { ChatBox, useTabBadge } from '@/components/cart/BuildUi';
import { useAuth } from '@/components/providers/AuthContext';
import { lineKey, restoreOp } from '@/lib/cart/sharedCart';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { db } from '@/lib/firebase/db';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import type { Cart, CartItem, Product } from '@/types';

import { BuildToasts, CartEmpty, CatalogPane, LockBanner, MobileTotal, TabButton } from './BuildPanes';
import { BuildHeader, CatalogCard, JoinFailed, LinkOff, NameGate, PaidScreen } from './BuildScreens';
import {
  fetchStock,
  filterCatalog,
  latestNews,
  sizeTableFrom,
  NAME_KEY,
  postShared,
  onlineViewers,
  pillowcaseSkus,
  readStorage,
  openShared,
  viewerId,
  writeStorage,
} from './buildSession';
import { CartFooter, CartLine } from './CartLine';
import { PickSheet } from './PickSheet';

type Status = 'loading' | 'ok' | 'off' | 'failed';
type Tab = 'produtos' | 'carrinho' | 'recados';

export default function BuildTogetherPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { loading: authLoading, startGuest } = useAuth();
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);
  const retry = () => (setStatus('loading'), setAttempt(a => a + 1));
  const [cart, setCart] = useState<Cart | null>(null);
  const [catalog, setCatalog] = useState<Product[]>([]);
  // Catálogo não veio: mostra o aviso com "Tentar de novo" em vez do esqueleto sem fim.
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [name, setName] = useState(() => readStorage(NAME_KEY));
  const [nameDraft, setNameDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<Product | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [threshold, setThreshold] = useState(0);
  const store = useStoreSettings();
  const sizeTable = useMemo(() => sizeTableFrom(store), [store]);
  // Produto que acabou de entrar pelo + do card (mostra o ✓ por um instante).
  const [tab, setTab] = useState<Tab>('carrinho');
  const [justAdded, setJustAdded] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(t);
  }, [error]);
  useEffect(() => {
    if (!justAdded) return;
    const t = setTimeout(() => setJustAdded(null), 1500);
    return () => clearTimeout(t);
  }, [justAdded]);
  const [removed, setRemoved] = useState<CartItem | null>(null);
  const [openedAt] = useState(() => Date.now());
  // Este navegador, pra não aparecer na própria lista de online.
  const [me] = useState(() => (typeof window === 'undefined' ? '' : viewerId()));
  const [now, setNow] = useState(openedAt);
  const [hiddenAt, setHiddenAt] = useState(0);

  // Catálogo em cache (/api/products), como a busca: antes cada pessoa que
  // abria o link lia todos os produtos ativos no Firestore. O preço do item
  // posto no carrinho o servidor lê na hora (/api/cart/shared).
  function fetchCatalog() {
    loadCatalog()
      .then(p => {
        setCatalog(p);
        setCatalogFailed(false);
      })
      .catch(() => setCatalogFailed(true));
  }
  useEffect(() => {
    fetchCatalog();
    void fetchPublicSettings().then(d => setThreshold(Math.max(0, Number(d.freeShippingThresholdCents) || 0)));
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    // Espera a sessão salva voltar: sem isso, abria uma anônima por cima da conta.
    if (authLoading) return;
    let alive = true;
    let unsub: (() => void) | undefined;
    (async () => {
      // Falha de internet não é link desligado: dizia para pedir um link novo.
      const { uid, result } = await openShared(token, startGuest);
      if (result !== 'ok') {
        if (alive) setStatus(result);
        return;
      }
      if (!alive) return;
      unsub = onSnapshot(
        doc(db, 'carts', uid),
        snap => {
          const c = snap.data() as Cart | undefined;
          if (!c || c.share?.token !== token) {
            // Link novo ainda não chegou ao cache local: espera o servidor.
            if (snap.metadata.fromCache) return;
            setStatus('off');
            return;
          }
          setCart(c);
          setStatus('ok');
        },
        () => setStatus('off'),
      );
    })();
    return () => {
      alive = false;
      unsub?.();
    };
  }, [token, authLoading, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dono no checkout: os itens ficam travados até ele voltar ou a trava vencer.
  const locked = !!cart?.share?.lockedUntil && cart.share.lockedUntil > now;
  const lockedMsg = `${cart?.share?.ownerName ?? 'Quem compartilhou'} está finalizando a compra. O carrinho está travado.`;

  /** true quando salvou; senão a mensagem de erro. */
  async function post(change: object): Promise<true | string> {
    const op = (change as { op?: string }).op;
    if (locked && op !== 'msg' && op !== 'like' && op !== 'ping') return lockedMsg;
    return postShared(token, name, change);
  }

  // "Estou aqui": entra na lista de online e renova enquanto a aba está aberta.
  const live = status === 'ok' && !!name && !cart?.share?.paidAt;
  useEffect(() => {
    if (!live) return;
    const ping = () => {
      if (document.visibilityState === 'visible') post({ op: 'ping' });
    };
    ping();
    const t = setInterval(ping, 45_000);
    document.addEventListener('visibilitychange', ping);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', ping);
    };
  }, [live, name]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = cart?.share;
  const log = share?.log ?? [];
  const chat = share?.chat ?? [];
  // Recados não lidos (bolinha da barra do celular): lido = tocou no botão.
  const seenKey = `mikma:montar-lido:${token}`;
  const [seenAt, setSeenAt] = useState(() => Number(readStorage(seenKey)) || 0);
  const unread = chat.filter(m => m.at > seenAt && m.by !== name).length;
  function markSeen() {
    const at = Date.now();
    setSeenAt(at);
    writeStorage(seenKey, String(at));
  }
  const lastLog = log[log.length - 1];
  const lastMsg = chat[chat.length - 1];
  const latest = latestNews(lastLog, lastMsg);
  // Aviso quando outra pessoa mexe (some sozinho).
  const toast =
    latest && latest.at > openedAt && latest.at !== hiddenAt && latest.by !== (name.trim() || 'Alguém') ? latest : null;
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setHiddenAt(toast.at), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Estoque dos itens do carrinho, pra avisar "só restam 2" e travar o +.
  const [stock, setStock] = useState<Record<string, number>>({});
  const skuKey = (cart?.items ?? [])
    .map(i => i.sku)
    .sort()
    .join(',');
  useEffect(() => {
    if (!skuKey) return;
    fetchStock(skuKey)
      .then(setStock)
      .catch(() => {});
  }, [skuKey]);

  const byId = useMemo(() => new Map(catalog.map(p => [p.id, p])), [catalog]);
  const pillowcases = useMemo(() => catalog.filter(p => p.category === 'Fronhas'), [catalog]);
  // Estoque das fronhas avulsas, para a troca no item do carrinho.
  const [pillowcaseStock, setPillowcaseStock] = useState<Record<string, number>>({});
  const pillowcaseKey = pillowcaseSkus(pillowcases);
  useEffect(() => {
    if (!pillowcaseKey) return;
    fetchStock(pillowcaseKey)
      .then(setPillowcaseStock)
      .catch(() => {});
  }, [pillowcaseKey, skuKey]);
  const categories = useMemo(() => [...new Set(catalog.map(p => p.category))], [catalog]);
  const shown = useMemo(() => filterCatalog(catalog, category, search), [catalog, category, search]);

  const items = cart?.items ?? [];
  const total = items.reduce((a, i) => a + i.unitPrice * i.quantity, 0);
  const count = items.reduce((a, i) => a + i.quantity, 0);
  const inCart = new Map<string, number>();
  items.forEach(i => inCart.set(i.productId, (inCart.get(i.productId) ?? 0) + i.quantity));
  const online = onlineViewers(share?.viewers, now, me);
  const owner = share?.ownerName;
  // Título da aba com o nome do dono. Reaplicado a cada troca de tela: o
  // Next devolve o título do layout quando a página muda de estado.
  useEffect(() => {
    if (owner) document.title = `Carrinho de ${owner} · Montar junto`;
  }, [owner, name, status]);
  useTabBadge([...log, ...chat], name.trim() || 'Alguém');
  const remaining = Math.max(0, threshold - total);
  const progress = threshold > 0 ? Math.min(100, (total / threshold) * 100) : 0;

  async function send(key: string, change: object) {
    setBusy(key);
    setError('');
    const r = await post(change);
    if (r !== true) setError(r);
    setBusy(null);
    return r === true;
  }

  // Item tirado por engano: volta com a mesma quantidade e fronha.
  async function undoRemove() {
    const item = removed;
    if (!item) return;
    setRemoved(null);
    const r = await post(restoreOp(item));
    if (r === true) return;
    setError(r);
    // Não voltou: o Desfazer continua ali para tentar de novo.
    setRemoved(item);
  }

  function saveName(v: string) {
    const clean = v.trim().slice(0, 24);
    if (!clean) return;
    setName(clean);
    writeStorage(NAME_KEY, clean);
  }

  const header = <BuildHeader live={live} owner={owner} online={online} />;

  if (status === 'loading') return <BuildSkeleton />;
  if (status === 'off' || status === 'failed') {
    return (
      <>
        {header}
        {status === 'off' ? <LinkOff /> : <JoinFailed onRetry={retry} />}
      </>
    );
  }

  // Pedido pago: o link fica só com a confirmação.
  if (share?.paidAt) {
    return (
      <>
        {header}
        <PaidScreen owner={owner} share={share} />
      </>
    );
  }

  // Porta de entrada: antes de ver o carrinho, a pessoa diz o nome. Tudo
  // que ela fizer nesta sessão (histórico, "por Ana", online) usa esse nome.
  if (!name) {
    return (
      <>
        {header}
        <NameGate
          owner={owner}
          items={items}
          count={count}
          nameDraft={nameDraft}
          setNameDraft={setNameDraft}
          onSave={saveName}
        />
      </>
    );
  }

  const tabBtn = (t: Tab, label: string, badge?: number) => (
    <TabButton
      key={t}
      active={tab === t}
      label={label}
      badge={badge}
      onSelect={() => {
        setTab(t);
        if (t === 'recados') markSeen();
      }}
    />
  );

  const cartPane = (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <CartEmpty onChoose={() => setTab('produtos')} />
        ) : (
          <ul className="divide-y divide-mist/70">
            {items.map(item => (
              <CartLine
                key={lineKey(item)}
                item={item}
                product={byId.get(item.productId)}
                catalogLoaded={catalog.length > 0}
                stock={stock}
                pillowcaseStock={pillowcaseStock}
                items={items}
                pillowcases={pillowcases}
                by={share?.addedBy?.[item.sku]}
                likes={share?.likes?.[item.sku] ?? []}
                me={name}
                busy={busy === lineKey(item)}
                locked={locked}
                onPick={setPicking}
                send={send}
                onRemoved={setRemoved}
              />
            ))}
          </ul>
        )}
      </div>
      <CartFooter
        count={count}
        total={total}
        threshold={threshold}
        remaining={remaining}
        progress={progress}
        owner={owner}
      />
    </>
  );

  const chatPane = (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 md:px-5">
      {/* Campo de escrever embaixo, como em qualquer conversa. */}
      <div className="mt-auto">
        <ChatBox id="montar-recados" messages={chat} now={now} me={name} onSend={text => post({ op: 'msg', text })} />
      </div>
    </div>
  );

  const catalogPane = (
    <CatalogPane
      search={search}
      setSearch={setSearch}
      categories={categories}
      category={category}
      setCategory={setCategory}
      catalogCount={catalog.length}
      shownCount={shown.length}
      catalogFailed={catalogFailed}
      onRetry={fetchCatalog}
    >
      {shown.map(p => (
        <CatalogCard
          key={p.id}
          p={p}
          n={inCart.get(p.id)}
          busy={busy === `quick:${p.id}`}
          locked={locked}
          justAdded={justAdded === p.id}
          onPick={() => setPicking(p)}
          onQuickAdd={async () => {
            if (await send(`quick:${p.id}`, { op: 'add', productId: p.id, variantId: p.variants[0].id })) {
              setJustAdded(p.id);
            }
          }}
        />
      ))}
    </CatalogPane>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {header}
      {locked && <LockBanner msg={lockedMsg} />}
      {/* Celular: uma coisa de cada vez, em abas. */}
      <div
        role="tablist"
        aria-label="Montar junto"
        className="mx-3 my-2 flex shrink-0 gap-1 rounded-full bg-warm p-1.5 md:hidden"
      >
        {tabBtn('produtos', 'Produtos')}
        {tabBtn('carrinho', 'Carrinho', count)}
        {tabBtn('recados', 'Recados', unread)}
      </div>

      <div className="min-h-0 flex-1 md:grid md:grid-cols-[minmax(0,1fr)_360px] lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className={`${tab === 'produtos' ? 'flex' : 'hidden'} h-full min-h-0 flex-col md:flex`}>{catalogPane}</div>
        <aside
          aria-label={tab === 'recados' ? 'Recados' : 'Carrinho'}
          className={`${tab === 'produtos' ? 'hidden' : 'flex'} border-mist h-full min-h-0 flex-col md:flex md:border-l md:bg-warm/20`}
        >
          <div
            role="tablist"
            aria-label="Carrinho e recados"
            className="m-3 mb-0 hidden shrink-0 gap-1 rounded-full bg-warm p-1.5 md:flex"
          >
            {tabBtn('carrinho', 'Carrinho', count)}
            {tabBtn('recados', 'Recados', unread)}
          </div>
          {tab === 'recados' ? chatPane : cartPane}
        </aside>
      </div>

      {/* Celular, fora do carrinho: total à vista com atalho. */}
      {tab !== 'carrinho' && <MobileTotal count={count} total={total} onOpen={() => setTab('carrinho')} />}

      <BuildToasts
        toast={toast}
        error={error}
        onCloseError={() => setError('')}
        removed={removed}
        onRemovedTimeout={() => setRemoved(null)}
        onUndo={undoRemove}
      />

      {picking && (
        <PickSheet
          product={picking}
          onClose={() => setPicking(null)}
          pillowcases={pillowcases}
          sizeTable={sizeTable}
          post={post}
        />
      )}
    </div>
  );
}
