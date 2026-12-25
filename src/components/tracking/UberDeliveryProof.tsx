'use client';

import { useEffect, useState } from 'react';

import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

type Delivery = Order['delivery'];
type TokenUser = { getIdToken(): Promise<string> } | null | undefined;

const UBER_GREEN = '#06C167';
const hhmm = (iso?: string) =>
  iso && !Number.isNaN(Date.parse(iso))
    ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE })
    : null;

/** Endereço de cada imagem do comprovante: a equipe lê do Storage; o cliente pela API do pedido. */
function useProofUrls(orderId: string, delivery: Delivery, audience: 'cliente' | 'loja', user: TokenUser) {
  const [urls, setUrls] = useState<{ picture?: string | null; signature?: string | null } | null>(null);
  const picture = delivery.proof?.picture;
  const signature = audience === 'loja' ? delivery.proof?.signature : undefined;

  useEffect(() => {
    if (!picture && !signature) return;
    let vivo = true;
    let blobUrl: string | null = null;
    (async () => {
      if (audience === 'loja') {
        const [{ storage }, { ref, getDownloadURL }] = await Promise.all([
          import('@/lib/firebase/storage'),
          import('firebase/storage'),
        ]);
        const get = (p?: string) =>
          p ? getDownloadURL(ref(storage, p)).catch(() => null) : Promise.resolve(undefined);
        const [pic, sig] = await Promise.all([get(picture), get(signature)]);
        if (vivo) setUrls({ picture: pic, signature: sig });
        return;
      }
      if (!user) return;
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/uber-proof`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) throw new Error(String(res.status));
      blobUrl = URL.createObjectURL(await res.blob());
      if (vivo) setUrls({ picture: blobUrl });
    })().catch(() => {
      if (vivo) setUrls({ picture: null, signature: null });
    });
    return () => {
      vivo = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [orderId, picture, signature, audience, user]);

  return urls;
}

/**
 * Comprovante da entrega Uber: foto do pacote entregue (cliente e equipe) e
 * assinatura de quem recebeu (só a equipe). A Uber pede que a loja mostre a
 * foto ao cliente; a cópia fica guardada mesmo depois que a Uber apaga a dela.
 */
export function UberDeliveryProof({
  orderId,
  delivery,
  audience,
  user,
}: {
  orderId: string;
  delivery: Delivery;
  audience: 'cliente' | 'loja';
  user?: TokenUser;
}) {
  const urls = useProofUrls(orderId, delivery, audience, user);
  const proof = delivery.proof;
  if (!proof?.picture && !proof?.signature) return null;
  const at = hhmm(delivery.deliveredAt) ?? hhmm(proof.savedAt);
  const showSignature = audience === 'loja' && !!proof.signature;

  return (
    <div className="border border-mist bg-paper overflow-hidden rounded-2xl">
      <div className="px-5 pt-4 pb-3">
        <p
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-[#05733f] dark:text-[#5fe3a1]"
          style={{ background: 'color-mix(in srgb, #06C167 16%, transparent)' }}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: UBER_GREEN }} aria-hidden="true" />
          {at ? `Entregue às ${at}` : 'Entregue'}
        </p>
        {proof.signerName && (
          <p className="mt-2 text-[13px] text-mid">
            Recebido por {proof.signerName}
            {audience === 'cliente' ? ' (assinou no app do entregador)' : ''}
          </p>
        )}
        {audience === 'loja' && (
          <p className="mt-1 text-[11.5px] text-faint">
            Comprovante guardado até o pedido ser anonimizado (5 anos). Serve de prova num &ldquo;não recebi&rdquo; ou
            numa contestação.
          </p>
        )}
      </div>
      <div className={`grid gap-2 px-5 pb-5 ${showSignature && proof.picture ? 'grid-cols-[3fr_2fr]' : 'grid-cols-1'}`}>
        {proof.picture && (
          <ProofImage url={urls?.picture} alt="Foto da entrega feita pelo entregador" label="Foto da entrega" />
        )}
        {showSignature && (
          <ProofImage
            url={urls?.signature}
            alt={`Assinatura${proof.signerName ? ` de ${proof.signerName}` : ''}`}
            label={proof.signerName ?? 'Assinatura'}
            white
          />
        )}
      </div>
    </div>
  );
}

function ProofImage({ url, alt, label, white }: { url?: string | null; alt: string; label: string; white?: boolean }) {
  const box = `border-mist relative block aspect-[4/3] overflow-hidden rounded-xl border ${white ? 'bg-white' : 'bg-warm'}`;
  if (!url) {
    return (
      <span className={`${box} flex items-center justify-center text-[12px] text-faint`}>
        {url === null ? 'Imagem indisponível' : 'Carregando…'}
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={`${box} transition-colors hover:border-ink`}>
      <img src={url} alt={alt} className={`h-full w-full ${white ? 'object-contain' : 'object-cover'}`} />
      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 text-[11px] text-white">{label}</span>
    </a>
  );
}

const REASONS: Record<string, string> = {
  UBER_DAMAGED_ITEM: 'Item danificado',
  UBER_MISSING_ITEM: 'Item faltando',
  UBER_WRONG_ITEM: 'Item errado',
  UBER_UNDELIVERED: 'Não entregue',
};
const FAULT: Record<string, string> = {
  UBER: 'culpa da Uber',
  MERCHANT: 'culpa da loja',
  PARTNER: 'culpa da loja',
  CUSTOMER: 'culpa do cliente',
};

/** Reembolsos que a Uber registrou na corrida (só a equipe vê). */
export function UberRefunds({ delivery }: { delivery: Delivery }) {
  const list = delivery.uberRefunds ?? [];
  if (!list.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {list.map(r => (
        <div key={r.id} className="border rounded-xl border-clay/40 bg-clay/10 px-4 py-3">
          <p className="text-[13px] font-semibold text-ink">Reembolso registrado pela Uber</p>
          {r.reasons.map((x, i) => (
            <p key={i} className="text-[12.5px] text-mid">
              {[
                REASONS[x.reason] ?? x.reason,
                x.faultOf ? (FAULT[x.faultOf] ?? x.faultOf) : null,
                x.items.join(', ') || null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ))}
          <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 text-[12.5px]">
            <dt className="text-mid">Uber devolve à loja</dt>
            <dd className="tabular-nums text-right font-semibold whitespace-nowrap text-ink">
              {formatCurrency(r.uberCents)}
            </dd>
            {r.partnerCents > 0 && (
              <>
                <dt className="text-mid">Loja devolve ao cliente</dt>
                <dd className="tabular-nums text-right font-semibold whitespace-nowrap text-ink">
                  {formatCurrency(r.partnerCents)}
                </dd>
              </>
            )}
          </dl>
        </div>
      ))}
    </div>
  );
}
