'use client';

/**
 * ConfirmDialog, substitui confirm(), alert() e prompt() nativos do navegador.
 *
 * DESIGN: singleton de módulo. Só um diálogo pode estar aberto por vez;
 * isso é intencional, todas as ações que precisam de confirmação são disparadas
 * por um clique do usuário (never em paralelo). Se duas chamadas concorrentes
 * acontecessem (improvável nesse caso de uso), a segunda sobrescreveria a primeira.
 *
 * USAGE (em qualquer componente/arquivo, sem hook):
 *   import { confirmDialog } from '@/components/ui/ConfirmDialog';
 *
 *   // Confirmação simples (devolve um objeto: sempre leia o confirmed,
 *   // `if (!resultado)` nunca barra nada):
 *   const { confirmed } = await confirmDialog({ message: 'Tem certeza?' });
 *   if (!confirmed) return;
 *
 *   // Confirmação destrutiva (botão vermelho):
 *   const { confirmed } = await confirmDialog({ message: 'Apagar?', variant: 'danger', confirmLabel: 'Apagar' });
 *
 *   // Prompt com campo de texto:
 *   const { confirmed, value } = await confirmDialog({ message: 'Motivo:', withInput: true });
 *   if (!confirmed) return;
 *   console.log(value); // texto digitado
 *
 *   // Alert puro (sem botão cancelar):
 *   await confirmDialog({ message: 'Algo deu errado.', alertOnly: true });
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useOverlay } from '@/lib/hooks/useOverlay';

// ── Types ──────────────────────────────────────────────────────────────────────

interface ConfirmOptions {
  /** Texto principal, a pergunta ou aviso */
  message: string;
  /** Subtexto opcional, menor, abaixo do message */
  detail?: string;
  /** Label do botão de confirmação (default: 'Confirmar') */
  confirmLabel?: string;
  /** Label do botão de cancelamento (default: 'Cancelar') */
  cancelLabel?: string;
  /**
   * 'default', botão de confirmar na cor da marca (#C4714A)
   * 'danger' , botão de confirmar vermelho (ações destrutivas/irreversíveis)
   */
  variant?: 'default' | 'danger';
  /** Se true, exibe um campo de texto; result.value terá o que foi digitado */
  withInput?: boolean;
  /** Placeholder do campo de texto (quando withInput=true) */
  inputPlaceholder?: string;
  /**
   * Se true, exibe apenas o botão "OK" sem opção de cancelar.
   * Equivale a um alert(), para avisos sem decisão.
   */
  alertOnly?: boolean;
}

interface ConfirmResult {
  confirmed: boolean;
  value?: string;
}

// ── Singleton de módulo ────────────────────────────────────────────────────────

interface PendingDialog {
  options: ConfirmOptions;
  resolve: (result: ConfirmResult) => void;
}

let pushPending: ((pending: PendingDialog) => void) | null = null;

/**
 * Abre o diálogo de confirmação e retorna uma Promise que resolve quando
 * o usuário clica em Confirmar/Cancelar ou pressiona Enter/Escape.
 */
export function confirmDialog(options: ConfirmOptions): Promise<ConfirmResult> {
  return new Promise(resolve => {
    if (!pushPending) {
      // ConfirmDialogHost ainda não montou (SSR ou fora do provider).
      // Fallback para o nativo como último recurso, nunca deve acontecer em produção.
      const ok = typeof window !== 'undefined' && window.confirm(options.message);
      resolve({ confirmed: !!ok });
      return;
    }
    pushPending({ options, resolve });
  });
}

// ── Host Component, monte uma única vez no Providers.tsx ─────────────────────

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<PendingDialog | null>(null);
  // `open` separado de `pending`: ao fechar, o conteúdo continua na tela
  // durante a animação de saída em vez de sumir de uma vez.
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // No painel quem lê é a vendedora, no celular: letra maior e botões de
  // 48px. A loja mantém o tamanho compacto de sempre.
  // Lido na hora de abrir (o diálogo só abre por clique, já no navegador).
  const [painel, setPainel] = useState(false);

  useEffect(() => {
    pushPending = p => {
      setInputValue('');
      setPainel(window.location.pathname.startsWith('/painel'));
      setPending(p);
      setOpen(true);
    };
    return () => {
      pushPending = null;
    };
  }, []);

  const hasInput = !!pending?.options.withInput;
  // Ação perigosa (apagar, cancelar, estornar, desistir, sair sem salvar),
  // no painel e na loja: o foco começa no botão seguro e o Enter solto não
  // confirma. Um toque sem querer ou um Enter não apagam nada; para destruir
  // é preciso tocar no botão vermelho de propósito.
  const safeFirst = pending?.options.variant === 'danger' && !pending.options.alertOnly;
  const { mounted, state } = useOverlay({
    open,
    onClose: () => resolve(false),
    panelRef,
    // Mesmo com campo de motivo: no celular, focar o campo abre o teclado
    // por cima dos botões.
    initialFocusRef: safeFirst ? cancelBtnRef : hasInput ? inputRef : confirmBtnRef,
    dismissible: !pending?.options.alertOnly,
  });

  // Enter confirma (exceto com campo de texto, que trata o próprio Enter)
  useEffect(() => {
    if (!open || hasInput || safeFirst) return;
    const onKey = (e: KeyboardEvent) => {
      // Enter num botão focado já dispara o clique dele (ex.: Cancelar).
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) resolve(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, hasInput, safeFirst, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  function resolve(confirmed: boolean) {
    if (!pending || !open) return;
    const value = pending.options.withInput ? inputValue : undefined;
    pending.resolve({ confirmed, value });
    setOpen(false);
  }

  if (!pending || !mounted) return null;

  const {
    message,
    detail,
    confirmLabel,
    cancelLabel,
    variant = 'default',
    withInput,
    inputPlaceholder,
    alertOnly,
  } = pending.options;

  // Com safeFirst o botão seguro é o cheio (o que chama o olho e o dedo) e
  // fica em cima no celular; o vermelho vira contorno, menor de peso.
  const confirmCls = safeFirst
    ? 'border-2 border-red-600 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40'
    : variant === 'danger'
      ? 'bg-red-600 text-white hover:bg-red-700'
      : 'bg-clay text-paper hover:bg-clay-d';
  const cancelCls = safeFirst
    ? 'bg-ink text-paper hover:bg-ink/90'
    : 'border border-mist text-mid hover:bg-warm hover:text-ink';

  return createPortal(
    <div
      className="overlay-backdrop fixed inset-0 z-[200] flex items-center justify-center p-4"
      data-state={state}
      onClick={() => {
        if (!alertOnly) resolve(false);
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role={alertOnly ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="confirm-dialog-message"
        aria-describedby={detail ? 'confirm-dialog-detail' : undefined}
        data-variant="dialog"
        className="bg-paper overlay-panel max-h-full w-full max-w-[400px] overflow-y-auto rounded-3xl shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header stripe */}
        <div className={`h-1 w-full ${variant === 'danger' ? 'bg-red-500' : 'bg-clay-l'}`} />

        {/* Content */}
        <div className="px-6 pt-5 pb-2">
          <p
            id="confirm-dialog-message"
            className={`${painel ? 'text-[1.0625rem]' : 'text-[14px]'} leading-snug font-semibold text-ink`}
          >
            {message}
          </p>
          {detail && (
            <p
              id="confirm-dialog-detail"
              className={`mt-1.5 ${painel ? 'text-[0.9375rem]' : 'text-[12px]'} leading-relaxed text-mid`}
            >
              {detail}
            </p>
          )}

          {withInput && (
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={e => setInputValue(e.target.value)}
              placeholder={inputPlaceholder ?? ''}
              onKeyDown={e => {
                // Enter que fecha a palavra do teclado (IME) não confirma; e
                // numa ação perigosa do painel o Enter do campo nunca confirma.
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (!safeFirst) resolve(true);
              }}
              className={`border border-mist bg-white mt-4 w-full rounded-xl px-3 py-2.5 ${painel ? 'text-base' : 'text-[13px]'} transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-faint focus:border-clay focus:ring-2 focus:ring-clay/20 dark:bg-warm`}
            />
          )}
        </div>

        {/* Actions. No celular do painel, um botão embaixo do outro na largura
            toda (o principal em cima); antes quebravam tortos à direita. */}
        <div
          className={`flex gap-2.5 px-6 py-5 ${painel ? `${safeFirst ? 'flex-col' : 'flex-col-reverse'} sm:flex-row sm:items-center sm:justify-end` : 'items-center justify-end'}`}
        >
          {!alertOnly && (
            <button
              ref={cancelBtnRef}
              type="button"
              onClick={() => resolve(false)}
              className={`${cancelCls} ${painel ? 'min-h-12 text-[0.9375rem]' : 'min-h-11 text-[12px]'} ${safeFirst && painel ? 'sm:order-last' : ''} rounded-full px-5 py-2.5 font-semibold transition-[background-color,color,scale] duration-micro ease-standard active:scale-[0.97] active:duration-press`}
            >
              {/* "Cancelar" ao lado de "Cancelar pedido" parece a ação. */}
              {cancelLabel ?? (safeFirst ? 'Voltar' : 'Cancelar')}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={() => resolve(true)}
            className={`${painel ? 'min-h-12 text-[0.9375rem]' : 'min-h-11 text-[12px]'} rounded-full px-5 py-2.5 font-semibold transition-[background-color,scale] duration-micro ease-standard active:scale-[0.97] active:duration-press ${confirmCls}`}
          >
            {confirmLabel ?? (alertOnly ? 'OK' : 'Confirmar')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
