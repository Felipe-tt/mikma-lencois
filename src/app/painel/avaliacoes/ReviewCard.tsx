import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { REPLY_MAX } from '@/lib/catalog/reviewSummary';
import { clearDraft, readDraft, writeDraft } from '@/lib/platform/replyDraft';
import { formatDateTime } from '@/lib/utils/format';
import type { Review } from '@/types';

const ACTION =
  'min-h-12 rounded-lg px-3 text-[15px] font-semibold transition-[background-color,color,scale] duration-150 active:scale-[0.97] disabled:opacity-50 sm:text-[13px]';

interface Props {
  review: Review;
  /** Nome do produto; fora de venda não vem no catálogo. */
  productName?: string;
  deleting: boolean;
  onDelete: () => void;
  /** Texto vazio apaga a resposta. Devolve a mensagem de erro, ou nada se gravou. */
  onReply: (text: string) => Promise<string | undefined>;
}

/** Uma avaliação no painel: de qual produto é, o que a pessoa disse e a resposta da loja. */
export function ReviewCard({ review: r, productName, deleting, onDelete, onReply }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Guardada neste aparelho: o celular descarta a página ao trocar de app.
  const draftId = `avaliacao_${r.id}`;
  const fieldId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // Fechar devolve o foco ao botão que abriu: o campo some junto com ele.
  const returnFocus = useRef(false);
  useEffect(() => {
    if (open) fieldRef.current?.focus();
    else if (returnFocus.current) openRef.current?.focus();
    returnFocus.current = open;
  }, [open]);

  async function removeReply() {
    const { confirmed } = await confirmDialog({
      message: 'Apagar a resposta?',
      detail: 'Ela some da página do produto na hora. A avaliação do cliente continua lá.',
      confirmLabel: 'Apagar resposta',
      variant: 'danger',
    });
    if (confirmed) await save('');
  }

  async function save(value: string) {
    setSaving(true);
    setError('');
    const failure = await onReply(value.trim());
    setSaving(false);
    if (failure) setError(failure);
    else {
      clearDraft(draftId);
      setText(value.trim());
      setOpen(false);
    }
  }

  return (
    <li className="px-5 py-4">
      <Link
        href={`/produtos/${r.productId}`}
        target="_blank"
        className="-mt-2 inline-flex min-h-12 items-center text-[15px] font-semibold text-clay-d hover:text-clay sm:text-[13px] dark:text-clay"
      >
        {productName ?? 'Ver o produto na loja'}
      </Link>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span
          role="img"
          className="text-[15px] tracking-[0.1em] text-amber-500 sm:text-[13px]"
          aria-label={`${r.rating} de 5 estrelas`}
        >
          {'★'.repeat(r.rating)}
          <span className="text-mist">{'★'.repeat(5 - r.rating)}</span>
        </span>
        <span className="text-[15px] font-semibold text-ink sm:text-[13px]">{r.userName}</span>
        <span className="text-sm text-faint sm:text-[12px]">{formatDateTime(r.createdAt)}</span>
        {r.editedAt && (
          <span className="text-sm text-faint sm:text-[12px]">Mudada pelo cliente em {formatDateTime(r.editedAt)}</span>
        )}
      </div>
      {r.comment ? (
        <p className="max-w-[75ch] text-[15px] leading-relaxed break-words whitespace-pre-line text-mid sm:text-[14px]">
          {r.comment}
        </p>
      ) : (
        <p className="text-[15px] text-faint italic sm:text-[13px]">Sem comentário</p>
      )}

      {r.reply && !open && (
        <div className="mt-3 max-w-[75ch] rounded-xl bg-warm px-4 py-3">
          <p className="text-[14px] font-semibold text-ink sm:text-[12px]">Sua resposta</p>
          <p className="mt-0.5 text-[15px] leading-relaxed break-words whitespace-pre-line text-mid sm:text-[14px]">
            {r.reply.text}
          </p>
        </div>
      )}

      {open ? (
        <form
          className="mt-3 max-w-[75ch]"
          onSubmit={e => {
            e.preventDefault();
            if (!saving && text.trim()) void save(text);
          }}
        >
          <label htmlFor={fieldId} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[13px]">
            Resposta para {r.userName}
          </label>
          <textarea
            id={fieldId}
            ref={fieldRef}
            value={text}
            onChange={e => {
              setText(e.target.value);
              writeDraft(draftId, { text: e.target.value, subject: '' });
            }}
            maxLength={REPLY_MAX}
            rows={3}
            aria-describedby={`${fieldId}-dica`}
            className="panel-input resize-y"
          />
          <p id={`${fieldId}-dica`} className="mt-1 text-[14px] leading-snug text-mid sm:text-[12px]">
            Todo mundo vê, na página do produto. Não escreva telefone, endereço nem dados do pedido.
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[15px] font-semibold text-red-700 sm:text-[13px]">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving || !text.trim()}
              className="btn-clay min-h-12 px-5 text-[15px] font-semibold sm:text-[13px]"
            >
              {saving ? 'Publicando…' : 'Publicar resposta'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={saving}
              className={`${ACTION} text-mid hover:bg-warm hover:text-ink`}
            >
              Cancelar
            </button>
            {r.reply && (
              <button
                type="button"
                onClick={() => void removeReply()}
                disabled={saving}
                className={`${ACTION} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10`}
              >
                Apagar resposta
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="mt-2 -ml-3 flex flex-wrap items-center gap-1">
          <button
            ref={openRef}
            type="button"
            onClick={() => {
              setText(t => t || readDraft(draftId)?.text || (r.reply?.text ?? ''));
              setError('');
              setOpen(true);
            }}
            className={`${ACTION} text-ink hover:bg-warm`}
          >
            {r.reply ? 'Mudar resposta' : 'Responder'}
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className={`${ACTION} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10`}
          >
            {deleting ? 'Apagando…' : 'Apagar avaliação'}
          </button>
        </div>
      )}
    </li>
  );
}
