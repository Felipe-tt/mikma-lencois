'use client';

import { parseBusinessHours, getOpenStatus, groupConsecutiveDays } from '@/lib/content/businessHours';
import type { StoreSettings } from '@/lib/settings/storeSettings';

interface TimelineItem {
  year: string;
  label: string;
  desc: string;
}

function parseTimeline(json: string): TimelineItem[] {
  try {
    const arr = JSON.parse(json || '[]');
    return Array.isArray(arr) ? arr.filter((t: TimelineItem) => t.year && t.desc) : [];
  } catch {
    return [];
  }
}

/** Espelha src/app/(shop)/sobre/page.tsx */
export function SobrePreview({ s }: { s: StoreSettings }) {
  const heroLine1 = s.aboutHeroLine1 || s.storeName || 'Mikma Lençóis';
  const heroLine2 = s.aboutHeroLine2 || `em ${s.storeCity || 'Blumenau'}, SC.`;

  const stats = [
    { label: s.aboutStat1Label || 'Localização', value: s.aboutStat1Value || s.storeCity || 'Blumenau, SC' },
    { label: s.aboutStat2Label || 'Entrega local', value: s.aboutStat2Value || 'Até 1 hora' },
    { label: s.aboutStat3Label || 'Cobertura', value: s.aboutStat3Value || 'Todo o Brasil' },
  ];

  const timelineTitle = s.aboutTimelineTitle || 'Nossa trajetória';
  const timeline = parseTimeline(s.aboutTimeline);
  const whatsappLabel = s.aboutWhatsappLabel || 'Falar no WhatsApp';
  const paras = [s.aboutPara1, s.aboutPara2, s.aboutPara3].filter(Boolean) as string[];

  return (
    <div className="bg-white dark:bg-warm">
      {/* Hero */}
      <div className="bg-paper relative overflow-hidden border-b border-[#E4DED5]">
        <div className="relative z-10 px-6 py-12 sm:px-10 sm:py-16">
          <div className="flex max-w-xl flex-col gap-4">
            <p className="text-[9px] font-bold tracking-[0.24em] text-clay-l uppercase">Sobre nós</p>
            <h1 className="font-display leading-[1.02] font-normal">
              <em className="block text-[clamp(1.8rem,6vw,3rem)] text-clay-l not-italic">{heroLine1}</em>
              <span className="mt-1 block text-[clamp(1.2rem,4vw,1.9rem)] text-ink/35">{heroLine2}</span>
            </h1>
          </div>
        </div>
      </div>

      {/* Corpo */}
      <div className="px-6 py-10 sm:px-10 sm:py-14">
        <div className="grid items-start gap-10 lg:grid-cols-[1fr_280px] lg:gap-14">
          {/* Texto + Timeline */}
          <div className="flex flex-col gap-9">
            {paras.length > 0 && (
              <div className="flex flex-col gap-4">
                {paras.map((para, i) => (
                  <p key={i} className={`leading-relaxed text-mid ${i === 0 ? 'text-[1rem]' : 'text-[13px]'}`}>
                    {para}
                  </p>
                ))}
              </div>
            )}

            {timeline.length > 0 && (
              <div>
                <p className="mb-6 text-[9px] font-bold tracking-[0.24em] text-clay-l uppercase">{timelineTitle}</p>
                <div className="relative">
                  <div className="absolute top-2 bottom-2 left-[38px] w-px bg-[#E4DED5]" />
                  <div className="flex flex-col gap-7">
                    {timeline.map((item, i) => (
                      <div key={i} className="flex items-start gap-5">
                        <div className="flex w-[38px] shrink-0 flex-col items-center pt-0.5">
                          <div className="relative z-10 h-2 w-2 shrink-0 rotate-45 bg-clay-l" />
                          <span className="font-display tabular-nums mt-2 text-[0.85rem] leading-none font-normal text-clay-l/60">
                            {item.year}
                          </span>
                        </div>
                        <div className="flex-1 border-b border-[#E4DED5]/60 pb-1.5">
                          <p className="mb-1 text-[10px] font-bold tracking-[0.1em] text-ink uppercase">{item.label}</p>
                          <p className="text-[12px] leading-relaxed text-mid">{item.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {paras.length === 0 && timeline.length === 0 && (
              <p className="border border-dashed border-[#E4DED5] py-6 text-center text-[12px] text-faint italic">
                Nenhum texto ou marco adicionado ainda, preencha ao lado para ver aqui.
              </p>
            )}
          </div>

          {/* Sidebar */}
          <div className="flex flex-col gap-3">
            <div className="border divide-y divide-[#E4DED5] border-[#E4DED5]">
              {stats.map(({ label, value }) => (
                <div key={label} className="flex flex-col gap-1 px-4 py-3.5">
                  <p className="text-[8px] font-bold tracking-[0.22em] text-faint uppercase">{label}</p>
                  <p className="font-display text-[1.2rem] leading-tight font-normal text-ink">{value}</p>
                </div>
              ))}
            </div>

            {(() => {
              const hours = parseBusinessHours(s.businessHours);
              const status = getOpenStatus(hours, s.businessHoursTimezone);
              const groups = groupConsecutiveDays(hours);
              return (
                <div className="border border-[#E4DED5] px-4 py-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <p className="text-[8px] font-bold tracking-[0.22em] text-faint uppercase">
                      Horário de funcionamento
                    </p>
                    <span
                      className={`flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-[9px] font-bold tracking-wide uppercase ${
                        status.isOpen ? 'bg-green-100 text-green-700' : 'bg-paper text-faint'
                      }`}
                    >
                      <span className={`h-1 w-1 rounded-full ${status.isOpen ? 'bg-green-500' : 'bg-faint'}`} />
                      {status.isOpen ? 'Aberto' : 'Fechado'}
                    </span>
                  </div>
                  <p className="mb-3 text-[11px] text-mid">{status.nextChangeLabel}</p>
                  <dl className="flex flex-col gap-1.5">
                    {groups.map(g => (
                      <div key={g.label} className="flex items-start justify-between gap-3 text-[11px]">
                        <dt className="shrink-0 pt-px text-faint">{g.label}</dt>
                        <dd
                          className={`tabular-nums flex flex-col items-end gap-0.5 text-right ${g.text === 'Fechado' ? 'text-faint' : 'text-ink'}`}
                        >
                          {g.ranges.map((r, idx) => (
                            <span key={idx}>{r}</span>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })()}

            {s.storeAddress && (
              <div className="border border-[#E4DED5] px-4 py-3.5">
                <p className="mb-2 text-[8px] font-bold tracking-[0.22em] text-faint uppercase">Endereço</p>
                <address className="text-[12px] leading-relaxed text-mid not-italic">
                  {s.storeAddress}
                  {s.storeNumber && `, ${s.storeNumber}`}
                  {s.storeComplement && `, ${s.storeComplement}`}
                  <br />
                  {s.storeNeighborhood && <>{s.storeNeighborhood} · </>}
                  {s.storeCity}
                  <br />
                  {s.storeCep && <>CEP {s.storeCep}</>}
                </address>
              </div>
            )}

            <div className="flex items-center justify-between bg-ink px-4 py-3 text-paper">
              <span className="text-[12px] font-semibold">{whatsappLabel}</span>
              <svg
                aria-hidden="true"
                className="h-3.5 w-3.5 opacity-60"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H3" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
