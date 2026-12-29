const MES = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

/**
 * A linha embaixo do nome bordado. Quem acabou de criar a conta recebe as
 * boas-vindas: "Cliente desde" o mês atual não diz nada a ninguém, então
 * só aparece para conta de um mês anterior.
 */
export function linhaDaEtiqueta(contaNova: boolean, desde: Date | null, agora = new Date()): string {
  if (contaNova) return 'Boas-vindas à Mikma';
  if (desde && desde < agora && MES.format(desde) !== MES.format(agora)) return `Cliente desde ${MES.format(desde)}`;
  return 'Que bom ter você de volta';
}
