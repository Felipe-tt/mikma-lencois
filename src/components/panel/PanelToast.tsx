'use client';
import { IconCheck } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';

/**
 * Aviso do painel depois de uma ação ("Salvo", "Pedido foi para A caminho").
 *
 * Estoque, Pedidos, Trocas e Produtos tinham cada um o seu, com tempos
 * diferentes (Trocas sumia em 3 s, a venda no Estoque em 2,6 s: curto para
 * quem lê devagar). Agora é um só: fica acima da barra de baixo (com a
 * folga do iPhone), 5 s na tela (7 s quando tem "Desfazer"), some ao tocar
 * e o leitor de tela lê sem interromper. Com a barra do "Alterar vários"
 * aberta, sobe para cima dela (ver .panel-toast no globals.css).
 *
 * `resetKey` recomeça a contagem num aviso novo com o mesmo texto; `check`
 * tira o ícone de feito quando o aviso pode ser um problema.
 */
export function PanelToast({
  msg,
  onDone,
  action,
  resetKey = msg,
  check = true,
}: {
  msg: string | null | undefined;
  onDone: () => void;
  action?: { label: string; onClick: () => void };
  resetKey?: unknown;
  check?: boolean;
}) {
  return (
    <Toast
      open={!!msg}
      duration={action ? 7000 : 5000}
      onTimeout={onDone}
      resetKey={resetKey}
      className="panel-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:max-w-sm"
    >
      {msg && (
        // Tocar no aviso fecha; o "Desfazer" faz a ação e também fecha.
        <div
          onClick={onDone}
          className="flex items-center gap-3 rounded-lg bg-ink px-5 py-3.5 text-[15px] leading-snug font-semibold text-paper shadow-lg sm:text-[13px]"
        >
          {check && <IconCheck size={16} className="shrink-0" />}
          <span className="flex-1">{msg}</span>
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="-my-3.5 -mr-2 min-h-12 shrink-0 px-2 underline decoration-white/50 underline-offset-2 hover:decoration-white"
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </Toast>
  );
}
