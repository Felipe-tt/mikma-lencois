import { PreviewButton } from '@/components/panel/PreviewModal';
import { TimelineEditor } from '@/components/panel/settings/SettingsEditors';
import { Row, Divider, F, TA } from '@/components/panel/settings/SettingsFields';
import { Card } from '@/components/ui/Card';
import { IconBell, IconBolt, IconCheck, IconImage, IconShield, IconTrend } from '@/components/ui/Icon';
import type { StoreSettings } from '@/lib/settings/storeSettings';

import { MoreOptions } from './MoreOptions';
import type { PreviewId, SetSetting } from './settingsForm';

// Aba Vitrine: textos do site.
export function StorefrontTab({
  settings,
  set,
  setPreview,
}: {
  settings: StoreSettings;
  set: SetSetting;
  setPreview: (p: PreviewId) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <Card
        variant="painel"
        icon={IconBell}
        title="Faixa de aviso no topo do site"
        desc="Uma frase curta numa faixa bem no alto de todas as páginas. Boa para avisar promoção ou frete grátis."
        aside={<PreviewButton onClick={() => setPreview('hero')} />}
      >
        <F
          label="Texto da faixa"
          value={settings.topbarText}
          onChange={v => set('topbarText', v)}
          placeholder="Entrega grátis acima de R$ 199 em Blumenau"
          hint="Aparece assim que você salvar. Para tirar a faixa do site, apague o texto e salve."
        />
      </Card>

      <Card
        variant="painel"
        icon={IconImage}
        title="Frase grande da página inicial"
        desc="A primeira coisa que o cliente lê ao abrir o site. São 3 linhas; a do meio fica em laranja."
        aside={<PreviewButton onClick={() => setPreview('hero')} />}
      >
        <F
          label="Linha 1"
          value={settings.heroLine1 ?? ''}
          onChange={v => set('heroLine1', v)}
          placeholder="O conforto"
        />
        <F
          label="Linha 2 (laranja)"
          value={settings.heroLine2 ?? ''}
          onChange={v => set('heroLine2', v)}
          placeholder="que acompanha"
          hint="Use a parte que você quer que chame mais atenção."
        />
        <F
          label="Linha 3"
          value={settings.heroLine3 ?? ''}
          onChange={v => set('heroLine3', v)}
          placeholder="seus sonhos."
          hint="Linha em branco: o site usa o texto de exemplo. Toque em Ver como fica para conferir."
        />
      </Card>

      <MoreOptions desc="Frases embaixo do banner, título dos destaques, fim da página inicial e página Sobre nós. Quase nunca precisa mexer.">
        <Card
          variant="painel"
          icon={IconCheck}
          title="Frases embaixo do banner"
          desc="4 frases curtas logo abaixo da frase grande. Dizem por que vale comprar aqui."
          aside={<PreviewButton onClick={() => setPreview('hero')} />}
        >
          {[1, 2, 3, 4].map(n => (
            <F
              key={n}
              label={`Frase ${n}`}
              value={(settings as unknown as Record<string, string>)[`heroTrust${n}`] ?? ''}
              onChange={v => set(`heroTrust${n}` as keyof StoreSettings, v)}
              placeholder={
                [
                  'Em Blumenau, chega cerca de 1h depois de sair da loja',
                  'Frete para todo o Brasil',
                  'PIX ou cartão',
                  'Qualidade direto de fábrica',
                ][n - 1]
              }
              hint={
                n === 4
                  ? 'Frase em branco: o site usa o exemplo. Só escreva o que a loja cumpre de verdade.'
                  : undefined
              }
            />
          ))}
        </Card>

        <Card
          variant="painel"
          icon={IconTrend}
          title="Título dos produtos em destaque"
          desc="O nome que aparece em cima dos produtos em destaque, na página inicial."
          aside={<PreviewButton onClick={() => setPreview('featured')} />}
        >
          <F
            label="Título"
            value={settings.featuredTitle}
            onChange={v => set('featuredTitle', v)}
            placeholder="Escolhas da semana"
            hint="Em branco, o site escreve Destaques."
          />
        </Card>

        <Card
          variant="painel"
          icon={IconBolt}
          title="Fim da página inicial"
          desc="A faixa escura no fim da página inicial: uma frase e dois botões. Um leva para os produtos, o outro para a página Sobre nós."
          aside={<PreviewButton onClick={() => setPreview('cta')} />}
        >
          <F
            label="Linha 1 da frase"
            value={settings.ctaSloganLine1 ?? ''}
            onChange={v => set('ctaSloganLine1', v)}
            placeholder="Feito em Blumenau."
          />
          <F
            label="Linha 2 (em laranja)"
            value={settings.ctaSloganLine2 ?? ''}
            onChange={v => set('ctaSloganLine2', v)}
            placeholder="Dorme bem."
          />
          <Row>
            <F
              label="Botão que leva aos produtos"
              value={settings.ctaBtn1 ?? ''}
              onChange={v => set('ctaBtn1', v)}
              placeholder="Comprar agora"
            />
            <F
              label="Botão que leva ao Sobre nós"
              value={settings.ctaBtn2 ?? ''}
              onChange={v => set('ctaBtn2', v)}
              placeholder="Nossa história"
            />
          </Row>
        </Card>

        <Card
          variant="painel"
          icon={IconShield}
          title="Página Sobre nós"
          desc="A página onde o cliente conhece a história da loja."
          aside={<PreviewButton onClick={() => setPreview('sobre')} />}
        >
          <Row>
            <F
              label="Título, parte em laranja"
              value={settings.aboutHeroLine1}
              onChange={v => set('aboutHeroLine1', v)}
              placeholder={settings.storeName || 'Mikma Lençóis'}
            />
            <F
              label="Título, parte em cinza"
              value={settings.aboutHeroLine2}
              onChange={v => set('aboutHeroLine2', v)}
              placeholder={`em ${settings.storeCity || 'Blumenau'}, SC.`}
            />
          </Row>
          <TA
            label="Primeiro parágrafo: como a loja começou"
            rows={4}
            value={settings.aboutPara1}
            onChange={v => set('aboutPara1', v)}
            placeholder="Conte como a loja nasceu e o que você vende..."
          />
          <TA
            label="Segundo parágrafo (opcional)"
            rows={3}
            value={settings.aboutPara2}
            onChange={v => set('aboutPara2', v)}
          />
          <TA
            label="Terceiro parágrafo (opcional)"
            rows={3}
            value={settings.aboutPara3}
            onChange={v => set('aboutPara3', v)}
            hint="Parágrafo em branco não aparece no site."
          />
          <Divider label="Quadros ao lado do texto" />
          <p className="-mt-2 text-[15px] leading-snug text-mid sm:text-[13px]">
            Três quadrinhos com uma informação rápida cada, como cidade e prazo de entrega.
          </p>
          {(
            [
              { lf: 'aboutStat1Label', vf: 'aboutStat1Value', pl: 'Localização', pv: 'Blumenau, SC' },
              {
                lf: 'aboutStat2Label',
                vf: 'aboutStat2Value',
                pl: 'Entrega local',
                pv: 'Cerca de 1h depois de sair da loja',
              },
              { lf: 'aboutStat3Label', vf: 'aboutStat3Value', pl: 'Cobertura', pv: 'Todo o Brasil' },
            ] as const
          ).map((r, i) => (
            <Row key={i}>
              <F
                label={`Quadro ${i + 1}: assunto`}
                value={(settings as unknown as Record<string, string>)[r.lf]}
                onChange={v => set(r.lf as keyof StoreSettings, v)}
                placeholder={r.pl}
              />
              <F
                label={`Quadro ${i + 1}: informação`}
                value={(settings as unknown as Record<string, string>)[r.vf]}
                onChange={v => set(r.vf as keyof StoreSettings, v)}
                placeholder={r.pv}
              />
            </Row>
          ))}
          <F
            label="Texto do botão do WhatsApp"
            value={settings.aboutWhatsappLabel}
            onChange={v => set('aboutWhatsappLabel', v)}
            placeholder="Falar no WhatsApp"
            hint="O botão abre o WhatsApp da loja (o número fica em Minha loja, Contato)."
          />
          <Divider label="História da loja, ano a ano" />
          <F
            label="Título dessa parte"
            value={settings.aboutTimelineTitle}
            onChange={v => set('aboutTimelineTitle', v)}
            placeholder="Nossa trajetória"
          />
          <TimelineEditor value={settings.aboutTimeline} onChange={v => set('aboutTimeline', v)} />
        </Card>
      </MoreOptions>
    </div>
  );
}
