/**
 * Saudação da tela de entrar pela hora do aparelho da pessoa: "Bom dia." das
 * 5h ao meio-dia, "Boa tarde." até as 18h e "Boa noite." no resto. Calculada
 * no navegador (a página é estática, sai igual para todo mundo).
 */
export type Periodo = 'manha' | 'tarde' | 'noite';

export const SAUDACAO: Record<Periodo, string> = {
  manha: 'Bom dia.',
  tarde: 'Boa tarde.',
  noite: 'Boa noite.',
};

export function periodoDoDia(hora: number): Periodo {
  if (hora >= 5 && hora < 12) return 'manha';
  if (hora >= 12 && hora < 18) return 'tarde';
  return 'noite';
}

/**
 * Script do <head> que marca o período no <html> antes da primeira pintura:
 * o título já aparece com a saudação certa, sem trocar depois de hidratar.
 * Mesma regra de periodoDoDia (conferida no teste).
 */
export const SCRIPT_PERIODO = `(function(){try{var h=new Date().getHours();document.documentElement.dataset.periodo=h>=5&&h<12?'manha':h>=12&&h<18?'tarde':'noite'}catch(e){}})();`;
