/**
 * A etiqueta de tecido da Mikma: o logo e, onde cabe, os dados da malha
 * (verdadeiros, os mesmos da loja). Decorativa.
 */
export function Etiqueta() {
  return (
    <div aria-hidden="true" className="aut-etiqueta">
      <div className="aut-corpo">
        <span className="aut-logo" />
        <p className="aut-dados">
          <span>Malha 100% algodão</span>
          <span>Feita em Blumenau, SC</span>
          <small>Direto da fábrica</small>
        </p>
      </div>
    </div>
  );
}
