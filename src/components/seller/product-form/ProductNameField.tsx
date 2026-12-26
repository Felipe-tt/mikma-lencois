import type { ProductFormModel } from './productForm';

// Nome do produto, com o nome sugerido pelo tipo e tamanho.
export function ProductNameField({ f }: { f: ProductFormModel }) {
  const {
    name,
    setName,
    nameEditedManually,
    setNameEditedManually,
    fieldError,
    currentNameSuggestion,
    justAutoUpdated,
    fieldErr,
  } = f;
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label htmlFor={f.fid('nome')} className="label mb-0">
          Nome do produto
        </label>
        {nameEditedManually && currentNameSuggestion && name !== currentNameSuggestion && (
          <button
            type="button"
            onClick={() => {
              setName(currentNameSuggestion);
              setNameEditedManually(false);
            }}
            className="-my-2 flex min-h-12 items-center gap-1.5 text-[15px] font-semibold text-clay transition-colors hover:text-ink sm:min-h-9 sm:gap-1 sm:text-[11px] sm:font-medium"
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
              <path d="M21 3v5h-5" />
              <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
              <path d="M3 21v-5h5" />
            </svg>
            Usar sugestão automática
          </button>
        )}
      </div>
      <div className="relative">
        <input
          id={f.fid('nome')}
          value={name}
          onChange={e => {
            setName(e.target.value);
            setNameEditedManually(true);
          }}
          placeholder="Ex.: Lençol Casal Malha Branco"
          autoComplete="off"
          enterKeyHint="next"
          aria-invalid={fieldError?.field === 'nome'}
          className={`input ${justAutoUpdated ? 'border-clay/40 bg-clay/[0.06]' : ''} ${fieldError?.field === 'nome' ? 'border-red-400' : ''}`}
        />
      </div>
      {!nameEditedManually && name && (
        <p className="mt-1 text-[15px] text-faint sm:text-[12.5px]" aria-live="polite">
          Preenchido sozinho com o tipo e o tamanho. Pode mudar se quiser.
        </p>
      )}
      {fieldErr('nome')}
    </div>
  );
}
