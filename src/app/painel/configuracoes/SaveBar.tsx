// Barra de salvar: fixa no celular quando há algo a salvar, no fim da
// página no desktop.
export function SaveBar({
  dirty,
  saved,
  saving,
  saveError,
  precosPendentes,
  handleSave,
}: {
  dirty: boolean;
  saved: boolean;
  saving: boolean;
  saveError: string;
  precosPendentes: boolean;
  handleSave: () => void;
}) {
  return (
    <div
      className={`${dirty || saved || saving || saveError || precosPendentes ? 'fixed' : 'hidden'} above-panel-tabbar right-0 left-0 z-30 animate-toast-in lg:relative lg:bottom-auto lg:mt-8 lg:block lg:animate-none`}
    >
      <div className="border-mist border-t bg-paper/95 px-4 py-3 backdrop-blur-md lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
        {saveError && (
          <p role="alert" className="mb-2 text-center text-[15px] leading-snug text-red-600 sm:text-[14px]">
            {saveError}
          </p>
        )}
        {/* O texto do botão muda para "Salvo", mas leitor de tela não lê troca de rótulo. */}
        <p role="status" className="sr-only">
          {saved ? 'Alterações salvas.' : ''}
        </p>
        <button
          onClick={handleSave}
          disabled={!saving && !dirty && !saved && !precosPendentes}
          aria-disabled={saving || undefined}
          aria-busy={saving}
          className="btn-sending flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.99] disabled:opacity-50 disabled:active:scale-100 aria-disabled:active:scale-100 lg:h-14"
        >
          {saving ? (
            <>
              <span className="spinner" />
              Salvando…
            </>
          ) : saved ? (
            'Salvo com sucesso!'
          ) : dirty ? (
            'Salvar alterações'
          ) : precosPendentes ? (
            'Atualizar preços do site'
          ) : (
            'Nenhuma alteração'
          )}
        </button>
        {/* Linha sempre presente: a barra não muda de altura ao salvar. */}
        <p
          aria-hidden="true"
          className={`mt-2 min-h-[1.25rem] text-center text-[15px] leading-5 font-semibold sm:text-[13px] ${saved && !dirty ? 'text-emerald-700 dark:text-emerald-400' : 'text-clay'}`}
        >
          {saving ? 'Salvando…' : dirty ? 'Você mudou algo e ainda não salvou.' : saved ? 'Salvo' : ''}
        </p>
      </div>
    </div>
  );
}
