import type { ProductFormModel } from './productForm';

// Barra de ação fixa: salvar, voltar e avançar.
export function ProductActionBar({ f }: { f: ProductFormModel }) {
  const { router, isEdit, active, saving, error, WIZARD_STEPS, wizardStep, fieldError, goNext, goBack, handleSubmit } =
    f;
  return (
    <div className="above-panel-tabbar border-mist fixed right-0 left-0 z-40 rounded-t-2xl border-t bg-paper/95 shadow-modal backdrop-blur-sm lg:left-64 lg:rounded-none lg:pb-[env(safe-area-inset-bottom)] lg:shadow-none">
      <div className="mx-auto flex max-w-xl flex-col gap-2 px-4 py-3">
        {(fieldError || error) && (
          <p role="status" className="text-center text-[15px] leading-snug font-medium text-red-600 sm:text-[12.5px]">
            {fieldError?.msg ?? error}
          </p>
        )}
        {isEdit ? (
          // Cancelar à esquerda e Salvar à direita, na mesma ordem do
          // cadastro (Cancelar/Voltar e Continuar): antes a edição invertia.
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/painel/produtos')}
              className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
            >
              Cancelar
            </button>
            <button
              onClick={() => handleSubmit('list')}
              disabled={saving}
              className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  Salvando…
                </>
              ) : (
                'Salvar alterações'
              )}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            {wizardStep > 1 ? (
              <button
                onClick={goBack}
                disabled={saving}
                className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
              >
                Voltar
              </button>
            ) : (
              <button
                onClick={() => router.push('/painel/produtos')}
                className="border border-mist shrink-0 rounded-xl px-5 py-3.5 text-[15px] font-medium text-mid transition-colors hover:bg-warm sm:py-3"
              >
                Cancelar
              </button>
            )}
            {wizardStep < WIZARD_STEPS.length ? (
              <button onClick={goNext} className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3">
                Continuar
              </button>
            ) : (
              <button
                onClick={() => handleSubmit('list')}
                disabled={saving}
                className="btn-primary flex-1 py-3.5 text-[15px] sm:py-3"
              >
                {saving ? (
                  <>
                    <span className="spinner" />
                    Salvando…
                  </>
                ) : active ? (
                  'Publicar na loja'
                ) : (
                  'Salvar escondido'
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
