'use client';

import { doc, getDoc } from 'firebase/firestore';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';

import { PanelBackLink } from '@/components/panel/PanelBackLink';
import { SwappedPillowcase } from '@/components/panel/SwappedPillowcase';
import { IconPrint } from '@/components/ui/Icon';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { fetchCustomerPii } from '@/lib/platform/pii.client';
import { STORE_DEFAULTS, type StoreSettings } from '@/lib/settings/storeSettings';
import { carrierNameVendor, isCorreios } from '@/lib/shipping/carriers';
import { formatCurrency, formatDate } from '@/lib/utils/format';
import type { Order, User } from '@/types';

const STORE_NAME = 'Mikma Lençóis';
const STORE_ADDRESS = process.env.NEXT_PUBLIC_STORE_ADDRESS || '';

function fmtDate(value: string | { toDate?: () => Date; seconds?: number } | null | undefined) {
  let d: Date;
  if (value && typeof value === 'object' && typeof value.toDate === 'function') {
    d = value.toDate();
  } else if (value && typeof value === 'object' && typeof value.seconds === 'number') {
    d = new Date(value.seconds * 1000);
  } else if (typeof value === 'string') {
    d = new Date(value);
  } else {
    return '-';
  }
  if (isNaN(d.getTime())) return '-';
  return formatDate(d);
}

export default function LabelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<User | null>(null);
  const store = useStoreSettings();
  const settings: StoreSettings = { ...STORE_DEFAULTS, ...store.data };
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [failed, setFailed] = useState(false);
  const [piiFailed, setPiiFailed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'orders', id));
        if (!snap.exists()) {
          setNotFound(true);
          return;
        }
        const o = { id: snap.id, ...snap.data() } as Order;
        setOrder(o);
        // Sem resposta do cadastro, o nome sai do próprio pedido.
        const uSnap = await getDoc(doc(db, 'users', o.userId)).catch(() => null);
        // CPF e telefone vêm da API (criptografados no banco, ver lib/platform/piiCrypto.ts).
        const pii = auth.currentUser ? await fetchCustomerPii(auth.currentUser, o.userId).catch(() => null) : null;
        setPiiFailed(!pii);
        setCustomer({ ...uSnap?.data(), ...(pii ?? {}) } as User);
      } catch (err) {
        // Sinal ruim: dizia "Pedido não encontrado. Pode ter sido apagado".
        console.error('[painel/etiqueta]', err);
        setFailed(true);
      } finally {
        setLoadingOrder(false);
      }
    })();
  }, [id]);
  // A folha só aparece com o endereço da loja, sem trocar o remetente depois.
  const loading = loadingOrder || (!notFound && store.status === 'loading');

  // Esqueleto com o desenho da folha (barra de cima + folha branca), em vez
  // de uma linha de texto que depois "virava" a página inteira.
  if (loading) {
    return (
      <div aria-busy="true" className="max-w-2xl animate-pulse">
        <span className="sr-only">Carregando etiqueta</span>
        <div className="mb-6 flex items-center justify-between">
          <div className="h-4 w-32 rounded-md bg-mist" />
          <div className="h-10 w-32 rounded-[var(--panel-radius-sm)] bg-mist" />
        </div>
        <div className="border border-mist bg-white flex h-[420px] flex-col gap-4 rounded-[var(--panel-radius-sm)] p-8 dark:bg-warm">
          <div className="h-6 w-40 rounded-md bg-mist" />
          <div className="h-3.5 w-2/3 rounded-md bg-warm" />
          <div className="h-3.5 w-1/2 rounded-md bg-warm" />
        </div>
      </div>
    );
  }
  if (failed) {
    return (
      <div role="alert" className="panel-card panel-empty max-w-2xl">
        <p className="text-[15px] font-medium text-ink">Não deu para abrir esta folha.</p>
        <p className="mt-1 text-[15px] text-mid">Confira a internet e tente de novo.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-primary mt-4 min-h-12 px-5 text-[15px]"
        >
          Tentar de novo
        </button>
      </div>
    );
  }
  if (notFound || !order) {
    return (
      <div className="panel-card panel-empty max-w-2xl">
        <p className="text-[15px] font-medium text-ink">Pedido não encontrado.</p>
        <p className="mt-1 text-[15px] text-mid">Ele pode ter sido apagado, ou o link está incompleto.</p>
        <Link href="/painel/pedidos" className="btn-outline mt-4 inline-flex min-h-12 items-center px-5 text-[15px]">
          Voltar aos pedidos
        </Link>
      </div>
    );
  }

  const customerName = customer?.name || order.customerName || 'Cliente';
  const totalItems = order.items.reduce((s, it) => s + it.quantity, 0);
  // Etiqueta oficial dos Correios gerada no pedido (contrato), se houver.
  const prePosting = (order.delivery as { prePostagem?: { codigoObjeto: string; coleta: boolean } } | undefined)
    ?.prePostagem;

  return (
    <div className="max-w-2xl">
      {/* A parte da tela (fora do papel) segue o resto do painel: letra de
          ler sem óculos e botão de imprimir grande, sem caixa alta. */}
      <div data-no-print className="mb-6 flex items-center justify-between gap-3">
        <PanelBackLink href={`/painel/pedidos/${order.id}`}>Voltar ao pedido</PanelBackLink>
        <button
          onClick={() => window.print()}
          type="button"
          className="flex min-h-12 items-center gap-2 rounded-[var(--panel-radius-sm)] bg-ink px-5 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97]"
        >
          <IconPrint size={16} /> Imprimir
        </button>
      </div>

      {piiFailed && isCorreios(order.delivery.carrier ?? '') && (
        <p
          data-no-print
          role="status"
          className="border mb-4 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 text-[15px] text-amber-900"
        >
          O CPF do cliente não carregou e a declaração está sem ele. Recarregue a página antes de imprimir.
        </p>
      )}

      {/* ── Conteúdo impresso ── */}
      {/* Nota de separação: rótulos em letra normal, como o resto do painel.
          A etiqueta de recortar e a declaração, mais abaixo, seguem em caixa
          alta: são papéis do pacote, lidos de relance no balcão dos Correios. */}
      <div className="border border-mist bg-white p-8 text-black print:border-0 print:p-0">
        <div className="mb-4 flex items-start justify-between border-b-2 border-black pb-4">
          <div>
            <p className="font-display text-xl">{STORE_NAME}</p>
            {STORE_ADDRESS && <p className="mt-0.5 max-w-[280px] text-[11px] text-neutral-600">{STORE_ADDRESS}</p>}
          </div>
          <div className="text-right">
            <p className="text-[12px] text-neutral-500">Pedido</p>
            <p className="text-lg leading-tight font-bold">#{order.id.slice(-8).toUpperCase()}</p>
            <p className="mt-1 text-[11px] text-neutral-500">{fmtDate(order.createdAt)}</p>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-6">
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-neutral-500">Destinatário</p>
            <p className="text-[14px] font-bold">{customerName}</p>
            <p className="mt-0.5 text-[13px]">
              {order.address.street}, {order.address.number}
              {order.address.complement ? `, ${order.address.complement}` : ''}
            </p>
            <p className="text-[13px]">{order.address.neighborhood}</p>
            <p className="text-[13px]">
              {order.address.city}, {order.address.state}
            </p>
            <p className="mt-0.5 text-[13px] font-semibold">CEP {order.address.cep}</p>
          </div>
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-neutral-500">Envio</p>
            <p className="text-[13px]">
              {order.delivery.carrier ? carrierNameVendor(order.delivery.carrier) : 'A definir'}
            </p>
            {order.delivery.trackingCode && (
              <p className="mt-0.5 text-[13px]">
                Rastreio: <strong>{order.delivery.trackingCode}</strong>
              </p>
            )}
            {order.couponCode && <p className="mt-0.5 text-[13px]">Cupom: {order.couponCode}</p>}
          </div>
        </div>

        <p className="mb-2 text-[12px] font-semibold text-neutral-500">
          O que embalar, {totalItems} {totalItems === 1 ? 'peça' : 'peças'}
        </p>
        <table className="w-full border-t border-b border-neutral-300 text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-neutral-500">
              <th className="py-1.5 font-semibold">Produto</th>
              <th className="py-1.5 font-semibold">Variação</th>
              <th className="py-1.5 text-right font-semibold">Qtd.</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, i) => (
              <tr key={i} className="border-t border-neutral-200">
                <td className="py-2 pr-2">{it.productName}</td>
                <td className="py-2 pr-2 text-neutral-600">
                  {itemDesc(it.variant)}
                  {(it.note || it.swapSku) && <SwappedPillowcase item={it} compacta />}
                </td>
                <td className="py-2 text-right font-semibold">{it.quantity}×</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-3 flex justify-end">
          <p className="text-[13px]">
            Total pago: <strong>{formatCurrency(order.totalCents)}</strong>
          </p>
        </div>

        <p className="mt-8 text-[10px] leading-relaxed text-neutral-400">
          Este documento é uma nota de separação/expedição de uso interno, não é um documento fiscal.
        </p>
      </div>

      {order.delivery.carrier && isCorreios(order.delivery.carrier) && (
        <>
          {/* ── Etiqueta de remetente/destinatário, pra recortar e colar no pacote ──
              Só sem a etiqueta oficial do contrato (gerada no pedido): com ela,
              esta seria uma segunda etiqueta no mesmo pacote. */}
          {!prePosting && (
            <div className="border border-mist bg-white mt-8 p-8 text-black print:break-before-page print:border-0 print:p-0">
              <p data-no-print className="mb-3 text-[11px] font-semibold text-mid">
                Etiqueta — recorte a caixa abaixo e cole na embalagem
              </p>
              <div className="border-2 border-dashed border-neutral-400 p-6">
                <div className="mb-6">
                  <p className="mb-1 text-[10px] font-bold tracking-wide text-neutral-500 uppercase">Remetente</p>
                  <p className="text-[14px] font-bold">{settings.storeName || STORE_NAME}</p>
                  <p className="text-[13px]">
                    {settings.storeAddress || STORE_ADDRESS || 'Endereço da loja não cadastrado em Configurações'}
                  </p>
                  {settings.storeCep && <p className="text-[13px]">CEP {settings.storeCep}</p>}
                  {settings.storeCnpj && (
                    <p className="mt-0.5 text-[12px] text-neutral-600">CNPJ {settings.storeCnpj}</p>
                  )}
                </div>
                <div className="border-t-2 border-black pt-4">
                  <p className="mb-1 text-[10px] font-bold tracking-wide text-neutral-500 uppercase">Destinatário</p>
                  <p className="text-[20px] font-bold">{customerName}</p>
                  <p className="mt-1 text-[16px]">
                    {order.address.street}, {order.address.number}
                    {order.address.complement ? `, ${order.address.complement}` : ''}
                  </p>
                  <p className="text-[16px]">{order.address.neighborhood}</p>
                  <p className="text-[16px]">
                    {order.address.city} - {order.address.state}
                  </p>
                  <p className="mt-1 text-[18px] font-bold">CEP {order.address.cep}</p>
                </div>
              </div>
            </div>
          )}

          {/* ── Declaração de Conteúdo, exigida pelos Correios pra postar mercadoria ── */}
          <div className="border border-mist bg-white mt-8 p-8 text-black print:break-before-page print:border-0 print:p-0">
            <p className="font-display mb-4 border-b-2 border-black pb-2 text-lg">Declaração de Conteúdo</p>

            <div className="mb-4 grid grid-cols-2 gap-6">
              <div>
                <p className="mb-1 text-[10px] font-bold tracking-wide text-neutral-500 uppercase">Remetente</p>
                <p className="text-[13px] font-semibold">{settings.storeName || STORE_NAME}</p>
                <p className="text-[12px]">{settings.storeAddress || STORE_ADDRESS}</p>
                {settings.storeCnpj && <p className="text-[12px]">CNPJ {settings.storeCnpj}</p>}
              </div>
              <div>
                <p className="mb-1 text-[10px] font-bold tracking-wide text-neutral-500 uppercase">Destinatário</p>
                <p className="text-[13px] font-semibold">{customerName}</p>
                <p className="text-[12px]">
                  {order.address.street}, {order.address.number} - {order.address.neighborhood}
                </p>
                <p className="text-[12px]">
                  {order.address.city}/{order.address.state} - CEP {order.address.cep}
                </p>
                {customer?.cpf && <p className="text-[12px]">CPF {customer.cpf}</p>}
              </div>
            </div>

            <table className="border w-full border-neutral-400 text-[13px]">
              <thead>
                <tr className="bg-neutral-100 text-left text-[10px] tracking-wide text-neutral-600 uppercase">
                  <th className="border-r border-neutral-400 px-2 py-1.5 font-semibold">Qtd.</th>
                  <th className="border-r border-neutral-400 px-2 py-1.5 font-semibold">
                    Espécie (descrição do conteúdo)
                  </th>
                  <th className="border-r border-neutral-400 px-2 py-1.5 text-right font-semibold">Valor unitário</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Valor total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((it, i) => (
                  <tr key={i} className="border-t border-neutral-400">
                    <td className="border-r border-neutral-400 px-2 py-2">{it.quantity}</td>
                    <td className="border-r border-neutral-400 px-2 py-2">
                      {it.productName} — {itemDesc(it.variant)}
                    </td>
                    <td className="border-r border-neutral-400 px-2 py-2 text-right">{formatCurrency(it.unitPrice)}</td>
                    <td className="px-2 py-2 text-right">{formatCurrency(it.unitPrice * it.quantity)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black">
                  <td colSpan={3} className="px-2 py-2 text-right font-bold">
                    Valor total declarado
                  </td>
                  <td className="px-2 py-2 text-right font-bold">
                    {formatCurrency(order.totalCents - (order.delivery.priceCents ?? 0))}
                  </td>
                </tr>
              </tfoot>
            </table>

            <p className="mt-4 text-[10px] leading-relaxed text-neutral-500">
              Declaro que o conteúdo descrito acima corresponde à mercadoria contida nesta encomenda, conforme exigido
              pelos Correios para o envio de mercadorias.
            </p>

            <div className="mt-10 grid grid-cols-2 gap-6">
              <div className="border-t border-black pt-1 text-[11px] text-neutral-500">Assinatura do remetente</div>
              <div className="text-[11px] text-neutral-500">Data: {fmtDate(new Date().toISOString())}</div>
            </div>

            <p data-no-print className="border-mist mt-6 border-t pt-4 text-[11px] text-mid">
              A agência costuma ter o formulário próprio em duas vias — se ela pedir, é só preencher lá com as mesmas
              informações desta folha. Esta impressão serve pra você não ter que descobrir os dados na hora, na fila.
            </p>
          </div>

          {/* ── Checklist antes de despachar ── */}
          <div data-no-print className="border mt-6 rounded-xl border-clay-l/30 bg-clay-l/10 p-5">
            <p className="mb-2 text-[12px] font-bold text-ink">Antes de despachar</p>
            <ul className="list-inside list-disc space-y-1 text-[12px] text-mid">
              {prePosting ? (
                <>
                  <li>
                    Cole no pacote a etiqueta dos Correios ({prePosting.codigoObjeto}), do botão &quot;Imprimir
                    etiqueta&quot; no pedido.
                  </li>
                  <li>A declaração de conteúdo desta folha vai dentro do pacote.</li>
                  <li>
                    {prePosting.coleta
                      ? 'Os Correios passam na loja para buscar.'
                      : 'Leve o pacote a uma agência dos Correios.'}{' '}
                    Quando pegarem o pacote, o pedido muda para Enviado sozinho e o cliente recebe o rastreio.
                  </li>
                </>
              ) : (
                <>
                  <li>
                    Gere a etiqueta dos Correios no pedido (botão &quot;Gerar etiqueta e pedir coleta&quot;): sai o
                    código de rastreio e os Correios passam na loja.
                  </li>
                  <li>
                    Sem etiqueta do contrato, leve esta folha à agência e confirme o despacho no pedido com o código que
                    a atendente te der.
                  </li>
                  <li>A declaração de conteúdo vai dentro do pacote.</li>
                </>
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

// Tamanho e cor. O tecido não entra: a declaração vai dentro do pacote e a
// loja só vende malha 100% algodão (pedidos antigos podem ter outro salvo).
function itemDesc(v: { size?: string; colorName?: string; color?: string }): string {
  return [v.size ? (SIZE_LABEL[v.size] ?? v.size) : '', v.colorName ?? ''].filter(Boolean).join(' · ');
}
