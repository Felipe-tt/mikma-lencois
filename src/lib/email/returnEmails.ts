import { escapeHtml } from '@/lib/shared/html';
import { formatCurrency, formatDayMonth } from '@/lib/utils/format';

import {
  BASE_URL,
  CONTACT_EMAIL,
  emailCallout,
  emailCta,
  emailHref,
  emailLayout,
  emailParagraph,
  emailSection,
  emailSignature,
  shortOrderId,
  STORE_NAME,
} from './layout';

/** O que mudou na troca e vale um e-mail para o cliente. */
export type ReturnNotice =
  'recebida' | 'aprovada' | 'codigo' | 'coleta' | 'chegou' | 'recusada' | 'concluida' | 'pagar';

interface ReturnEmailInput {
  kind: ReturnNotice;
  type: 'troca' | 'devolucao';
  orderId: string;
  name: string;
  /** Código de postagem dos Correios e último dia para postar (ISO). */
  reversa?: { codigoObjeto: string; validade: string };
  /** Por onde as peças voltam (sem o campo: Correios). */
  devolverPor?: 'correios' | 'uber' | 'loja';
  /** Endereço da loja numa linha, para quem entrega no balcão. */
  enderecoLoja?: string;
  /** Link da Uber para acompanhar o entregador que vai buscar. */
  coletaUrl?: string;
  /** Recusa: o motivo que a loja escreveu. */
  motivoRecusa?: string;
  /** Recusada depois de aprovada, porque as peças não voltaram. */
  encerrada?: boolean;
  /** Troca com diferença: quanto falta pagar da peça nova, até quando e onde. */
  pagar?: { cents: number; ate?: string; url: string };
  /** Convidado: link que já abre a troca sem senha (lib/auth/guestAccess.ts). */
  link?: string;
}

export function buildReturnEmail({
  kind,
  type,
  orderId,
  name,
  reversa,
  devolverPor = 'correios',
  enderecoLoja,
  coletaUrl,
  motivoRecusa,
  encerrada,
  pagar,
  link,
}: ReturnEmailInput) {
  const id = shortOrderId(orderId);
  const url = link ?? `${BASE_URL}/pedidos/${orderId}/troca`;
  const what = type === 'troca' ? 'troca' : 'devolução';
  const What = type === 'troca' ? 'Troca' : 'Devolução';
  // Notícia ruim (recusa) não leva ponto de exclamação na saudação.
  const greeting = `Olá, <strong>${escapeHtml(name)}</strong>${kind === 'recusada' ? '.' : '!'}`;
  const codeBlock = reversa
    ? emailCallout(`<p style="margin:0 0 4px;font-size:12px;color:#705A48;">Código de postagem dos Correios</p>
        <p style="margin:0;font-family:monospace;font-size:20px;font-weight:bold;color:#1E1208;letter-spacing:.06em;">${escapeHtml(reversa.codigoObjeto)}</p>`)
    : '';
  const postingStep = reversa
    ? `Embale as peças e leve a qualquer agência dos Correios até <strong>${formatDayMonth(reversa.validade)}</strong>. Informe o código no balcão: o envio é por nossa conta, você não paga nada.`
    : '';

  const payUntil = pagar?.ate ? ` até ${formatDayMonth(pagar.ate)}` : '';
  const payLine = pagar
    ? `Para receber a peça nova, pague ${formatCurrency(pagar.cents)} (diferença e frete) por PIX${payUntil}.`
    : '';
  const payBlock = pagar
    ? emailCallout(
        `<p style="margin:0 0 4px;font-size:12px;color:#705A48;">Falta pagar a peça nova</p><p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${payLine} <a href="${emailHref(pagar.url)}" style="color:#9A4A28;font-weight:bold;">Pagar por PIX</a></p>`,
      )
    : '';

  const nextStep =
    type === 'troca'
      ? 'Se a troca gerou um envio novo, você recebe o rastreio por e-mail.'
      : 'O dinheiro volta assim: o pedido inteiro, pelo mesmo meio de pagamento; só parte dele, por PIX no CPF de quem comprou. Você recebe um e-mail quando ele for enviado.';

  const approvedOther =
    devolverPor === 'loja'
      ? {
          subject: `${What} aprovada, pedido #${id}`,
          title: `${What} aprovada`,
          body: `${emailParagraph(`${greeting} Aprovamos a sua ${what}.`)}${emailParagraph(`Leve as peças na loja quando puder, no horário de funcionamento${enderecoLoja ? `: <strong>${escapeHtml(enderecoLoja)}</strong>` : ''}. Não precisa agendar.`)}`,
          text: `Olá, ${name}! Aprovamos a sua ${what} do pedido #${id}. Leve as peças na loja quando puder${enderecoLoja ? `: ${enderecoLoja}` : ''}.`,
        }
      : {
          subject: `${What} aprovada, pedido #${id}`,
          title: `${What} aprovada`,
          body: reversa
            ? `${emailParagraph(`${greeting} Aprovamos a sua ${what}.`)}${codeBlock}${emailParagraph(postingStep)}`
            : `${emailParagraph(`${greeting} Aprovamos a sua ${what}.`)}${emailParagraph('Em seguida você recebe o código para enviar as peças pelos Correios, sem custo.', { muted: true })}`,
          text: reversa
            ? `Olá, ${name}! Aprovamos a sua ${what} do pedido #${id}. Código dos Correios: ${reversa.codigoObjeto}. Leve o pacote a qualquer agência até ${formatDayMonth(reversa.validade)}; o envio é por nossa conta.`
            : `Olá, ${name}! Aprovamos a sua ${what} do pedido #${id}. Em seguida você recebe o código para enviar pelos Correios, sem custo.`,
        };

  const c = {
    // Confirmação imediata de que o pedido chegou (Decreto 7.962/2013, art. 5º, § 4º).
    recebida: {
      // "Solicitação": "pedido de troca do pedido #X" repetia a palavra.
      subject: `Recebemos sua solicitação de ${what}, pedido #${id}`,
      title: `Solicitação de ${what} recebida`,
      body: `${emailParagraph(`${greeting} Recebemos a sua solicitação de ${what} e já estamos analisando.`)}${emailParagraph(
        type === 'devolucao'
          ? 'Quando as peças chegarem e forem conferidas, devolvemos o dinheiro: o pedido inteiro, pelo mesmo meio de pagamento; só parte dele, por PIX no CPF de quem comprou. Te avisamos por e-mail em cada etapa.'
          : 'Te avisamos por e-mail quando a troca for aprovada, com o jeito de mandar as peças, sem custo.',
        { muted: true },
      )}`,
      text: `Olá, ${name}! Recebemos a sua solicitação de ${what} do pedido #${id} e já estamos analisando. Te avisamos por e-mail em cada etapa.`,
    },
    aprovada:
      devolverPor === 'uber'
        ? {
            subject: `${What} aprovada, pedido #${id}`,
            title: `${What} aprovada`,
            body: `${emailParagraph(`${greeting} Aprovamos a sua ${what}.`)}${emailParagraph('Vamos combinar um horário com você e mandar um entregador da Uber buscar as peças no seu endereço. Deixe tudo embalado. Você não paga nada.')}`,
            text: `Olá, ${name}! Aprovamos a sua ${what} do pedido #${id}. Vamos combinar um horário e mandar um entregador da Uber buscar as peças, sem custo.`,
          }
        : approvedOther,
    codigo: {
      subject: `Código para enviar sua ${what}, pedido #${id}`,
      title: 'Seu código dos Correios',
      body: `${emailParagraph(`${greeting} Aqui está o código para devolver as peças.`)}${codeBlock}${emailParagraph(postingStep)}`,
      text: `Olá, ${name}! Código dos Correios para a ${what} do pedido #${id}: ${reversa?.codigoObjeto ?? ''}. Leve o pacote a qualquer agência até ${reversa ? formatDayMonth(reversa.validade) : ''}; o envio é por nossa conta.`,
    },
    coleta: {
      subject: `Entregador a caminho para buscar sua ${what}, pedido #${id}`,
      title: 'O entregador está indo buscar',
      body: `${emailParagraph(`${greeting} Chamamos um entregador da Uber para buscar as peças da sua ${what}.`)}${emailParagraph('Deixe o pacote pronto e entregue a ele quando chegar. O envio é por nossa conta.')}`,
      text: `Olá, ${name}! Um entregador da Uber está indo buscar as peças da ${what} do pedido #${id}. Deixe o pacote pronto; o envio é por nossa conta.${coletaUrl ? `\n\nAcompanhe o entregador:\n${coletaUrl}` : ''}`,
    },
    chegou: {
      subject: `Recebemos as peças da sua ${what}, pedido #${id}`,
      title: 'As peças chegaram',
      body: `${emailParagraph(`${greeting} O pacote da sua ${what} chegou na loja.`)}${emailParagraph(`Vamos conferir as peças e te avisamos quando a ${what} estiver concluída.`, { muted: true })}`,
      text: `Olá, ${name}! O pacote da ${what} do pedido #${id} chegou na loja. Vamos conferir e te avisamos quando estiver concluída.`,
    },
    pagar: {
      subject: `Falta pagar a peça nova da troca, pedido #${id}`,
      title: 'Sua peça nova está separada',
      body: `${emailParagraph(`${greeting} A loja separou de novo a peça nova da sua troca.`)}${emailParagraph(payLine)}`,
      text: `Olá, ${name}! A loja separou de novo a peça nova da troca do pedido #${id}. ${payLine}`,
    },
    recusada: {
      subject: `Sobre a sua ${what}, pedido #${id}`,
      title: encerrada ? `${What} encerrada` : `${What} não aprovada`,
      body: `${emailParagraph(`${greeting} ${encerrada ? `A sua ${what} foi encerrada sem as peças voltarem para a loja.` : `Analisamos a sua solicitação de ${what} e, desta vez, não conseguimos aprovar.`}`)}${motivoRecusa ? emailCallout(`<p style="margin:0 0 4px;font-size:12px;color:#705A48;">Motivo</p><p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${escapeHtml(motivoRecusa)}</p>`) : ''}${emailParagraph(`Se não concordar ou tiver alguma dúvida, é só responder este e-mail ou escrever para ${escapeHtml(CONTACT_EMAIL)}.`, { muted: true })}`,
      text: `Olá, ${name}. ${encerrada ? `A ${what} do pedido #${id} foi encerrada sem as peças voltarem para a loja.` : `Não conseguimos aprovar a ${what} do pedido #${id}.`}${motivoRecusa ? ` Motivo: ${motivoRecusa}` : ''} Responda este e-mail se tiver dúvida.`,
    },
    concluida: {
      subject: `${What} concluída, pedido #${id}`,
      title: `${What} concluída`,
      body: `${emailParagraph(`${greeting} As peças chegaram e a sua ${what} foi concluída.`)}${emailParagraph(nextStep, { muted: true })}`,
      text: `Olá, ${name}! A ${what} do pedido #${id} foi concluída. ${nextStep}`,
    },
  }[kind];

  // Depois da recusa não há o que acompanhar: o botão só abre os detalhes.
  let ctaLabel = `Acompanhar ${what}`;
  if (kind === 'codigo' || (kind === 'aprovada' && devolverPor === 'correios')) ctaLabel = 'Ver código e como enviar';
  else if (kind === 'recusada') ctaLabel = `Ver detalhes da ${what}`;
  const withPay = !!pagar && (kind === 'aprovada' || kind === 'concluida');
  let cta = emailCta(ctaLabel, url);
  if (kind === 'coleta' && coletaUrl) cta = emailCta('Acompanhar o entregador', coletaUrl);
  if (kind === 'pagar' && pagar) cta = emailCta('Pagar por PIX', pagar.url);
  const html = emailLayout(
    `
    ${emailSection({ eyebrow: `Pedido #${id}`, title: c.title, html: `${c.body}${withPay ? payBlock : ''}${cta}` })}
    ${emailSignature()}`,
    { preheader: c.text.slice(0, 110) },
  );
  return {
    subject: `${c.subject} | ${STORE_NAME}`,
    html,
    text: `${c.text}${withPay ? `\n\n${payLine}` : ''}${pagar && (withPay || kind === 'pagar') ? `\nPagar: ${pagar.url}` : ''}\n\nAcompanhe a ${what}:\n${url}`,
  };
}
