import type { Metadata } from 'next';
import Image from 'next/image';

import { JsonLd } from '@/components/seo/JsonLd';
import { BusinessHoursCard } from '@/components/storefront/BusinessHoursCard';
import { IconArrowLong } from '@/components/ui/Icon';
import { parseBusinessHours, WEEKDAYS } from '@/lib/content/businessHours';
import { shareMeta, STORE_SUMMARY } from '@/lib/content/seo';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { getStoreSettings } from '@/lib/settings/settings';
import { maskCep } from '@/lib/shared/masks';

// Sem isso a página herdava o título e a descrição da home.
export async function generateMetadata(): Promise<Metadata> {
  const s = await getStoreSettings();
  const name = s.storeName || 'Mikma Lençóis';
  const city = s.storeCity || 'Blumenau';
  const title = 'Sobre';
  const description = `Conheça a ${name}: lençóis, fronhas e jogos de lençol em malha 100% algodão direto da fábrica em ${city}, SC, com entrega rápida na cidade e envio para todo o Brasil.`;
  return {
    title,
    description,
    alternates: { canonical: '/sobre' },
    ...shareMeta({ title: 'Sobre nós', description, path: '/sobre' }),
  };
}

export default async function AboutPage() {
  const s = await getStoreSettings();

  const heroLine1 = s.aboutHeroLine1 || s.storeName || 'Mikma Lençóis';
  const heroLine2 = s.aboutHeroLine2 || `em ${s.storeCity || 'Blumenau'}, SC.`;

  const stats = [
    { label: s.aboutStat1Label || 'Localização', value: s.aboutStat1Value || s.storeCity || 'Blumenau, SC' },
    { label: s.aboutStat2Label || 'Entrega local', value: s.aboutStat2Value || 'Cerca de 1h depois de sair da loja' },
    { label: s.aboutStat3Label || 'Cobertura', value: s.aboutStat3Value || 'Todo o Brasil' },
  ];

  const timelineTitle = s.aboutTimelineTitle || 'Nossa trajetória';

  let timeline: Array<{ year: string; label: string; desc: string }> = [];
  try {
    timeline = JSON.parse(s.aboutTimeline || '[]');
  } catch {}
  timeline = timeline.filter(t => t.year && t.desc);

  const whatsappLabel = s.aboutWhatsappLabel || 'Falar no WhatsApp';
  const whatsappHref = storeWhatsapp(s);
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    [
      s.storeAddress && [s.storeAddress, s.storeNumber].filter(Boolean).join(', '),
      s.storeNeighborhood,
      s.storeCity,
      s.storeState,
      s.storeCep,
    ]
      .filter(Boolean)
      .join(', '),
  )}`;

  // LocalBusiness com horário de funcionamento — Google pode mostrar
  // isso direto no resultado de busca (e no Google Maps, se o negócio
  // também estiver cadastrado lá com o mesmo nome/endereço).
  const DAY_NAME: Record<string, string> = {
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
    sun: 'Sunday',
  };
  const businessHours = parseBusinessHours(s.businessHours);
  const openingHoursSpecification = WEEKDAYS.flatMap(({ key }) => {
    const day = businessHours[key];
    if (day.closed) return [];
    return day.ranges.map(r => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${DAY_NAME[key]}`,
      opens: r.open,
      closes: r.close,
    }));
  });
  // Fim de ano: dias com horário próprio (o Google mostra "horário especial").
  const holidayDays = parseBusinessHours(s.businessHours, s.holidayHours).especiais ?? {};
  const specialOpeningHoursSpecification = Object.entries(holidayDays).flatMap(([date, day]) =>
    day.closed
      ? [{ '@type': 'OpeningHoursSpecification', validFrom: date, validThrough: date, opens: '00:00', closes: '00:00' }]
      : day.ranges.map(r => ({
          '@type': 'OpeningHoursSpecification',
          validFrom: date,
          validThrough: date,
          opens: r.open,
          closes: r.close,
        })),
  );
  const localBusinessJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: s.storeName || 'Mikma Lençóis',
    url: 'https://mikma.com.br/sobre',
    description: STORE_SUMMARY,
    parentOrganization: { '@type': 'Organization', name: 'GPM Têxtil' },
    ...(s.storeCity && { address: { '@type': 'PostalAddress', addressLocality: s.storeCity, addressCountry: 'BR' } }),
    ...(s.storePhone && { telephone: s.storePhone }),
    ...(openingHoursSpecification.length > 0 && { openingHoursSpecification }),
    ...(specialOpeningHoursSpecification.length > 0 && { specialOpeningHoursSpecification }),
  };

  return (
    <div>
      <JsonLd data={localBusinessJsonLd} />
      {/* ── Hero ── */}
      {/* Foto real da fábrica, nítida, com degradê escuro pro texto. Antes
          ficava com 18% de opacidade atrás do título, lavada e sem leitura. */}
      <div className="theme-locked relative overflow-hidden bg-ink">
        <div className="pointer-events-none absolute inset-0 select-none">
          {/* Maior elemento da primeira tela (LCP): priority só pré-carrega,
              sem fetchPriority a foto vinha com prioridade baixa. */}
          <Image
            src="/sobre-bg.jpg"
            alt="Fachada da fábrica da Mikma em Blumenau"
            fill
            priority
            fetchPriority="high"
            sizes="100vw"
            className="object-cover object-center"
          />
          <div className="absolute inset-0 bg-[linear-gradient(100deg,rgba(30,18,8,0.88)_0%,rgba(30,18,8,0.7)_42%,rgba(30,18,8,0.15)_100%)]" />
        </div>
        <div className="container-shop relative z-10 pt-24 pb-16 sm:pt-36 sm:pb-24 lg:pt-44 lg:pb-28">
          <div className="flex max-w-2xl animate-fade-up flex-col gap-6">
            <p className="text-[14px] text-paper/75">Sobre nós</p>
            <h1 className="font-display leading-[1.02] font-normal tracking-[-0.02em]">
              <span className="block text-[2.8rem] text-paper sm:text-6xl lg:text-[5.5rem]">{heroLine1}</span>
              <em className="mt-1 block text-[1.9rem] text-[#EBC9A6] sm:text-4xl lg:text-[3.4rem]">{heroLine2}</em>
            </h1>
          </div>
        </div>
      </div>

      {/* ── Corpo ── */}
      <div className="container-shop section-md">
        <div className="grid items-start gap-16 lg:grid-cols-[1fr_340px] lg:gap-24">
          {/* Texto + Timeline */}
          <div className="flex flex-col gap-12">
            {[s.aboutPara1, s.aboutPara2, s.aboutPara3].filter(Boolean).length > 0 && (
              <div className="flex flex-col gap-5">
                {[s.aboutPara1, s.aboutPara2, s.aboutPara3].filter(Boolean).map((paragraph, i) => (
                  <p
                    key={i}
                    className={`max-w-[72ch] leading-relaxed text-mid ${i === 0 ? 'text-[1.15rem]' : 'text-[15px]'}`}
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            )}

            {timeline.length > 0 && (
              <div>
                <p className="page-label mb-8">{timelineTitle}</p>
                <div className="relative">
                  <div className="absolute top-3 bottom-3 left-[25px] w-px bg-mist" />
                  <div className="flex flex-col gap-7">
                    {timeline.map((item, i) => (
                      <div key={i} className="flex items-start gap-7 [&:last-child>div:last-child]:border-0">
                        <div className="flex w-[50px] shrink-0 flex-col items-center pt-0.5">
                          <div className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full bg-clay ring-4 ring-paper" />
                          <span className="bg-paper font-display tabular-nums relative z-10 mt-2 px-1 py-0.5 text-[1.05rem] leading-none font-normal text-clay">
                            {item.year}
                          </span>
                        </div>
                        <div className="flex-1 border-b border-mist/60 pb-7">
                          <p className="mb-1 text-[15px] font-medium text-ink">{item.label}</p>
                          <p className="max-w-[72ch] text-[14px] leading-relaxed text-mid">{item.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="flex flex-col gap-4 lg:sticky lg:top-24">
            <div className="border border-mist divide-y divide-mist overflow-hidden rounded-2xl">
              {stats.map(({ label, value }) => (
                <div key={label} className="flex flex-col gap-1.5 px-6 py-5">
                  <p className="text-[13px] text-faint">{label}</p>
                  <p className="font-display text-[1.65rem] leading-tight font-normal text-ink">{value}</p>
                </div>
              ))}
            </div>

            <BusinessHoursCard
              businessHours={s.businessHours}
              timezone={s.businessHoursTimezone}
              holidayHours={s.holidayHours}
            />

            {s.storeAddress && (
              // O endereço abre no mapa: no celular, cai direto no app de
              // mapas com a rota. Antes era só texto para copiar.
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-mist group block rounded-2xl px-6 py-5 transition-colors duration-150 hover:border-mist-d"
              >
                <p className="mb-2 text-[13px] text-faint">Endereço</p>
                <address className="text-[14px] leading-relaxed text-mid not-italic">
                  {s.storeAddress}
                  {s.storeNumber && `, ${s.storeNumber}`}
                  {s.storeComplement && `, ${s.storeComplement}`}
                  <br />
                  {s.storeNeighborhood && <>{s.storeNeighborhood} · </>}
                  {s.storeCity}
                  <br />
                  {s.storeCep && <>CEP {maskCep(s.storeCep)}</>}
                </address>
                <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  Como chegar
                  <IconArrowLong
                    strokeWidth={2}
                    className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
                  />
                </span>
              </a>
            )}

            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center justify-between rounded-2xl bg-ink px-6 py-4 text-paper transition-colors duration-200 hover:bg-clay"
              >
                <span className="text-[14px] font-semibold">{whatsappLabel}</span>
                <IconArrowLong
                  strokeWidth={2}
                  className="h-4 w-4 opacity-60 transition-[opacity,translate] duration-150 ease-out group-hover:translate-x-0.5 group-hover:opacity-100 motion-reduce:transition-none"
                />
              </a>
            )}

            {/* E-mail também à vista: quem não usa WhatsApp não tinha o
                contato nesta página (só lá no rodapé). */}
            {s.storeEmail?.trim() && (
              <p className="px-1 text-[13px] leading-relaxed text-mid">
                Prefere e-mail?{' '}
                <a
                  href={`mailto:${s.storeEmail.trim()}`}
                  className="relative break-all text-ink underline decoration-mist-d underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 hover:text-clay"
                >
                  {s.storeEmail.trim()}
                </a>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
