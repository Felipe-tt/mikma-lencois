import {
  BASE_URL,
  CONTACT_EMAIL,
  emailCallout,
  emailCta,
  emailLayout,
  emailParagraph,
  emailSection,
  emailSignature,
} from '@/lib/email/layout';
import { escapeHtml } from '@/lib/shared/html';
import { TIME_ZONE } from '@/lib/utils/format';

interface Mail {
  subject: string;
  html: string;
  text: string;
}

const brasilia = (d: Date) =>
  `${d.toLocaleString('pt-BR', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' })} (horário de Brasília)`;

/**
 * Senha trocada pelo link de "esqueci a senha". Antes a troca não avisava
 * ninguém: quem tivesse acesso à caixa de entrada trocava a senha e a dona
 * da conta só descobria quando não conseguia mais entrar.
 */
export function passwordChangedEmail(a: { name: string; when: Date }): Mail {
  const when = brasilia(a.when);
  const resetUrl = `${BASE_URL}/entrar`;
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: 'Segurança da conta',
      title: 'Sua senha foi alterada',
      html: [
        emailParagraph(
          `Olá, <strong>${escapeHtml(a.name)}</strong>. A senha da sua conta na <strong>Mikma Lençóis</strong> foi trocada em ${escapeHtml(when)}. Todos os aparelhos saíram da conta e precisam entrar de novo.`,
        ),
        emailParagraph('Foi você? Não precisa fazer nada.'),
        emailCallout(
          `<p style="margin:0 0 4px;font-size:14px;color:#2C1F14;line-height:1.6;"><strong>Não foi você?</strong> Alguém tem acesso ao seu e-mail. Troque a senha do e-mail, peça uma senha nova da loja em "Esqueci a senha" e fale com a gente em ${escapeHtml(CONTACT_EMAIL)}.</p>${emailCta('Ir para o login', resetUrl, { secondary: true })}`,
        ),
      ].join(''),
    })}
    ${emailSignature()}`,
    {
      replyHint: false,
      footerNote: 'Este é um e-mail automático de segurança da sua conta.',
      preheader: 'A senha da sua conta foi trocada. Se foi você, não precisa fazer nada.',
    },
  );
  const text = [
    `Olá, ${a.name}.`,
    '',
    `A senha da sua conta na Mikma Lençóis foi trocada em ${when}. Todos os aparelhos saíram da conta e precisam entrar de novo.`,
    '',
    'Foi você? Não precisa fazer nada.',
    '',
    `Não foi você? Alguém tem acesso ao seu e-mail. Troque a senha do e-mail, peça uma senha nova da loja em "Esqueci a senha" (${resetUrl}) e fale com a gente em ${CONTACT_EMAIL}.`,
    '',
    'Mikma Lençóis',
  ].join('\n');
  return { subject: 'Sua senha foi alterada | Mikma Lençóis', html, text };
}

/**
 * Conta excluída pelo cliente em Meus dados. Confirma o que foi apagado e o
 * que fica (pedidos pagos e notas fiscais, por obrigação fiscal), e avisa
 * quem não pediu: uma sessão roubada podia apagar a conta em silêncio.
 */
export function accountDeletedEmail(a: { name: string; when: Date; cancelledOrders: number }): Mail {
  const when = brasilia(a.when);
  let cancelledLine = '';
  if (a.cancelledOrders === 1) {
    cancelledLine = 'O pedido que ainda não tinha sido pago foi cancelado, sem nenhuma cobrança.';
  } else if (a.cancelledOrders > 1) {
    cancelledLine = `Os ${a.cancelledOrders} pedidos que ainda não tinham sido pagos foram cancelados, sem nenhuma cobrança.`;
  }
  const retentionNote = 'Os pedidos pagos e as notas fiscais ficam guardados pelo prazo que a lei exige.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: 'Sua conta',
      title: 'Sua conta foi excluída',
      html: [
        emailParagraph(
          `Olá, <strong>${escapeHtml(a.name)}</strong>. Como você pediu, excluímos a sua conta na <strong>Mikma Lençóis</strong> em ${escapeHtml(when)}: dados de cadastro, endereço, cartões salvos, carrinho, favoritos e avaliações.`,
        ),
        cancelledLine ? emailParagraph(escapeHtml(cancelledLine)) : '',
        emailParagraph(escapeHtml(retentionNote), { muted: true }),
        emailCallout(
          `<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;"><strong>Não foi você?</strong> Responda este e-mail ou escreva para ${escapeHtml(CONTACT_EMAIL)} o quanto antes.</p>`,
        ),
      ].join(''),
    })}
    ${emailSignature()}`,
    {
      preheader: 'Excluímos a sua conta, como você pediu.',
    },
  );
  const text = [
    `Olá, ${a.name}.`,
    '',
    `Como você pediu, excluímos a sua conta na Mikma Lençóis em ${when}: dados de cadastro, endereço, cartões salvos, carrinho, favoritos e avaliações.`,
    ...(cancelledLine ? [cancelledLine] : []),
    retentionNote,
    '',
    `Não foi você? Responda este e-mail ou escreva para ${CONTACT_EMAIL} o quanto antes.`,
    '',
    'Mikma Lençóis',
  ].join('\n');
  return { subject: 'Sua conta foi excluída | Mikma Lençóis', html, text };
}
