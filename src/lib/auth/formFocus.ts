/**
 * Senha recusada: o foco volta para o campo da senha, com ela selecionada.
 * O que a pessoa digitar substitui a senha errada, sem tocar no campo nem
 * apagar caractere por caractere (antes o foco ficava no botão). No celular
 * o teclado já abre ali.
 */
export function retypePassword(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.focus();
    el.select();
  });
}

/**
 * Erro num campo depois do envio: o foco vai para ele no próximo quadro (o
 * erro já está no aria-describedby). O leitor de tela lê o rótulo e o erro
 * uma vez só, e no teclado a pessoa corrige ali mesmo, sem voltar ao topo.
 */
export function focusField(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

/**
 * Ref para o título de uma etapa que troca o formulário inteiro (ex.: "Veja
 * seu e-mail"): o formulário some com o foco dentro e ele caía no <body>.
 * Função fixa de propósito: ref nova a cada render roubaria o foco de novo
 * a cada segundo do contador de reenvio. Use com tabIndex={-1}.
 */
export function focusOnMount(el: HTMLElement | null) {
  el?.focus({ preventScroll: true });
}
