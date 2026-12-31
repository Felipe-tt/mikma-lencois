import { focusOnMount } from '@/lib/auth/formFocus';

/** O link pode estar bom, mas a loja não respondeu: tenta o mesmo de novo. */
export function SemResposta({ texto, onTentar }: { texto: string; onTentar: () => void }) {
  return (
    <div role="alert">
      <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
        Sem <em>resposta.</em>
      </h1>
      <p className="aut-apoio mt-2.5 mb-4">{texto}</p>
      <button type="button" onClick={onTentar} className="aut-botao">
        Tentar de novo
      </button>
    </div>
  );
}
