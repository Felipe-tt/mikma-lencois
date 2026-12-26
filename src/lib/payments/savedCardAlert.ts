import { BASE_URL, emailCta, emailLayout, emailParagraph, emailSection, emailSignature } from '@/lib/email/layout';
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
  // Bandeira desconhecida: "cartão final 4242", não "cartão Cartão final 4242".
  const brand = brandLabel(a.brand);
  const card = brand === 'Cartão' ? `final ${a.lastFour}` : `${brand} final ${a.lastFour}`;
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
    }) + emailSignature(),
    { replyHint: false, footerNote: 'E-mail automático de segurança.', preheader: `Cartão ${card} salvo na sua conta` },
  );
  const text = [
    `O cartão ${card} foi salvo na sua conta da Mikma para as próximas compras.`,
    '',
    `Quando: ${when}`,
    `De onde: ${place} (IP ${a.ip})`,
    '',
    'Não foi você? Remova o cartão e troque a senha agora:',
    url,
    '',
    'Mikma Lençóis',
  ].join('\n');
  await sendEmail({ to: a.to, subject: 'Cartão salvo na sua conta da Mikma', text, html });
}
