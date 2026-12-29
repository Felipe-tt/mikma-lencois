/**
 * O nome do cadastro, que o servidor devolve quando o link do e-mail é
 * confirmado. Fica só na memória, para a tela da senha já abrir com ele na
 * etiqueta; aberta direto, ela fica só com o logo.
 */
let nome = '';

export const guardarNomeConfirmado = (n: unknown) => void (nome = typeof n === 'string' ? n : '');
export const nomeConfirmado = () => nome;
