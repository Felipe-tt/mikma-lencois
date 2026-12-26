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
  /**
   * Título do e-mail: o que é para fazer ("Confirme seu e-mail"). Com ele a
   * saudação desce para o primeiro parágrafo; sem ele o título é "Olá, nome!".
   */
  title?: string;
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
  /** Título: o que aconteceu ("Seu pedido saiu para entrega"). Texto puro. */
  headline: string;
  /** Texto puro (sai escapado). */
  bodyText: string;
  buttonLabel: string;
  actionUrl: string;
  /** Linha pequena acima do título (ex: "Pedido #AB12CD34"). */
  eyebrow?: string;
  /** Código que o cliente fala ao entregador: sai em destaque, fácil de achar na hora. */
  deliveryCode?: string;
}

/**
 * E-mail curto de atualização de entrega Uber (saiu para entrega, entregue,
 * etc). Usa o layout único dos e-mails de pedido; o rodapé convida a
 * responder (o envio tem replyTo pro contato da loja). O título diz o que
 * aconteceu: antes era "Olá, Maria!" com "A caminho" pequeno em cima, e o
 * código de entrega ficava no meio do parágrafo.
 */
export function deliveryStatusEmailHtml({
  greetingName,
  headline,
  bodyText,
  buttonLabel,
  actionUrl,
  eyebrow,
  deliveryCode,
}: DeliveryStatusEmailInput): string {
  const codeBlock = deliveryCode
    ? emailCallout(`
      <p style="margin:0 0 4px;font-size:13px;color:#7A6656;">Código de entrega</p>
      <p style="margin:0;font-family:monospace;font-size:24px;font-weight:bold;color:#1E1208;letter-spacing:.2em;">${escapeHtml(deliveryCode)}</p>
      <p style="margin:6px 0 0;font-size:13px;color:#705A48;">Fale este código para o entregador na hora de receber.</p>`)
    : '';
  return emailLayout(
    `
    ${emailSection({
      eyebrow,
      title: headline,
      html: `
        ${emailParagraph(`Olá, ${escapeHtml(greetingName)}! ${escapeHtml(bodyText)}`)}
        ${codeBlock}
        ${emailCta(buttonLabel, actionUrl)}`,
    })}
    ${emailSignature()}`,
    { preheader: plainPreview(deliveryCode ? `${bodyText} Código de entrega: ${deliveryCode}.` : bodyText) },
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
  title,
  introText,
  buttonLabel,
  actionUrl,
  securityNote,
  expiryNote,
}: ActionEmailInput): string {
  return emailLayout(
    `
    ${emailSection({
      title: title ?? `Olá, ${greetingName}!`,
      html: `
        ${emailParagraph(title ? `Olá, <strong>${escapeHtml(greetingName)}</strong>! ${introText}` : introText)}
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
