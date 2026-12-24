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
