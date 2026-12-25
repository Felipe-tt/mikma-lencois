import { BASE_URL, emailCta, emailLayout, emailParagraph, emailSection } from '@/lib/email/layout';
import { sendEmail } from '@/lib/email/send';
import { brandLabel } from '@/lib/payments/savedCards';
import { escapeHtml } from '@/lib/shared/html';
import { TIME_ZONE } from '@/lib/utils/format';

/**
 * Aviso por e-mail quando um cartão novo é salvo na conta, como os bancos e
 * as lojas grandes fazem: se não foi a pessoa, ela remove na hora.
 */
export async function notifyCardSaved(a: {
  to: string;
  brand: string;
  lastFour: string;
  ip: string;
  place: string;
}): Promise<void> {
  const when = new Date().toLocaleString('pt-BR', {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const card = `${brandLabel(a.brand)} final ${a.lastFour}`;
  const place = a.place || 'local desconhecido';
  const url = `${BASE_URL}/conta/cartoes`;
  const html = emailLayout(
    emailSection({
      eyebrow: 'Segurança da conta',
      title: 'Cartão salvo na sua conta',
      html: [
        emailParagraph(
          `O cartão <strong>${escapeHtml(card)}</strong> foi salvo na sua conta da Mikma para as próximas compras.`,
        ),
        emailParagraph(
          `<strong>Quando:</strong> ${escapeHtml(when)}<br><strong>De onde:</strong> ${escapeHtml(place)} (IP ${escapeHtml(a.ip)})`,
        ),
        emailParagraph(
          'O número do cartão não fica com a Mikma: ele é guardado com criptografia e só a bandeira e o final aparecem para você.',
          { muted: true },
        ),
        emailCta('Ver cartões salvos', url),
        emailParagraph(
          '<strong>Não foi você?</strong> Remova o cartão em Minha conta, Cartões salvos, e troque a senha agora.',
          { muted: true },
        ),
      ].join(''),
    }),
    { replyHint: false, footerNote: 'E-mail automático de segurança.', preheader: `${card} salvo na sua conta` },
  );
  const text = `O cartão ${card} foi salvo na sua conta da Mikma em ${when}, ${place} (IP ${a.ip}). Não foi você? Remova em ${url} e troque a senha agora.`;
  await sendEmail({ to: a.to, subject: 'Cartão salvo na sua conta da Mikma', text, html });
}
