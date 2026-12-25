import {
  emailCallout,
  emailCta,
  emailHref,
  emailLayout,
  emailParagraph,
  emailSection,
  emailSignature,
} from '@/lib/email/layout';
import { escapeHtml, htmlToText } from '@/lib/shared/html';

/** introText, securityNote e expiryNote são HTML fixo do código (levam <strong>): nunca dado de fora. */
interface ActionEmailInput {
  greetingName: string;
  /** Texto explicando o que aconteceu e o que o botão faz */
  introText: string;
  buttonLabel: string;
  actionUrl: string;
  /** Texto de aviso de segurança (ex: "se você não pediu isso...") */
  securityNote: string;
  /** Texto pequeno embaixo, em geral mencionando o tempo de validade */
  expiryNote: string;
}

interface DeliveryStatusEmailInput {
  greetingName: string;
  headline: string;
  /** Texto puro (sai escapado). */
  bodyText: string;
  buttonLabel: string;
  actionUrl: string;
}

/**
 * E-mail curto de atualização de entrega Uber (saiu para entrega, entregue,
 * etc). Usa o layout único dos e-mails de pedido; o rodapé convida a
 * responder (o envio tem replyTo pro contato da loja).
 */
export function deliveryStatusEmailHtml({
  greetingName,
  headline,
  bodyText,
  buttonLabel,
  actionUrl,
}: DeliveryStatusEmailInput): string {
  return emailLayout(
    `
    ${emailSection({
      eyebrow: headline,
      title: `Olá, ${greetingName}!`,
      html: `
        ${emailParagraph(escapeHtml(bodyText))}
        ${emailCta(buttonLabel, actionUrl)}`,
    })}
    ${emailSignature()}`,
    { preheader: plainPreview(bodyText) },
  );
}

// Prévia da caixa de entrada a partir de um trecho com HTML.
function plainPreview(html: string): string {
  return htmlToText(html)
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
}

/**
 * E-mail com botão de ação central, usado tanto para confirmar e-mail no
 * cadastro quanto para redefinir senha. Em vez de pedir para o usuário
 * digitar um código de 6 dígitos, o botão já leva para a página certa com
 * o token de verificação na URL, sem nenhuma digitação manual.
 *
 * Inclui o link em texto puro como alternativa, para clientes de e-mail
 * que bloqueiam botões/HTML rico (raro, mas existe).
 */
export function actionButtonEmailHtml({
  greetingName,
  introText,
  buttonLabel,
  actionUrl,
  securityNote,
  expiryNote,
}: ActionEmailInput): string {
  return emailLayout(
    `
    ${emailSection({
      title: `Olá, ${greetingName}!`,
      html: `
        ${emailParagraph(introText)}
        ${emailCta(buttonLabel, actionUrl)}
        <p style="margin:0 0 18px;font-size:12px;color:#705A48;">${expiryNote}</p>
        <p style="margin:0 0 6px;font-size:12px;color:#705A48;line-height:1.6;">
          Se o botão não funcionar, copie e cole este link no navegador:<br>
          <a href="${emailHref(actionUrl)}" style="color:#9A4A28;word-break:break-all;">${escapeHtml(actionUrl)}</a>
        </p>
        ${emailCallout(`<p style="margin:0;font-size:13px;color:#705A48;line-height:1.6;">${securityNote}</p>`)}`,
    })}
    ${emailSignature()}`,
    {
      replyHint: false,
      footerNote: 'Este é um e-mail automático de segurança da sua conta.',
      preheader: plainPreview(introText),
    },
  );
}
