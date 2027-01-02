import { useEffect, useState } from 'react';
import { AlertTriangle, Droplets, ExternalLink, Layers, MapPin, Waves } from 'lucide-react';
import { api } from '../../api/client';
import type { ModuleId, RegionItem } from '../../types/canalwatch';
import { roundPeople } from '../map/peopleRange.ts';
import { ListenButton } from '../common/ListenButton';
import { areaLike } from '../../utils/everyday';
import { useSimple } from '../../utils/viewMode';
import { InfoTip } from '../common/InfoTip';

interface ForecastSuiteCardsProps {
  region: RegionItem | null;
  activeModule: ModuleId;
  lang?: 'en' | 'bn';
}

const NOT_MEASURED: Record<string, [string, string]> = {
  buildings_and_roads: ['buildings and roads', 'ভবন ও রাস্তা'],
  long_water_history: ['water history since 1984', '১৯৮৪ সাল থেকে পানির ইতিহাস'],
  yearly_change: ['change over a full year', 'পুরো এক বছরের পরিবর্তন'],
  bare_ground: ['bare ground', 'খোলা মাটি'],
  plant_cover: ['plants on the water', 'পানিতে গাছপালা'],
  greenness: ['greenness', 'সবুজের পরিমাণ'],
};

const TIER_BN: Record<string, string> = {
  normal: 'কম', low: 'কম', watch: 'মাঝারি', moderate: 'মাঝারি', warning: 'উচ্চ', high: 'উচ্চ', severe: 'খুব উচ্চ', critical: 'খুব উচ্চ',
};

/** In Bangla mode, English-only server text folds away (the Bangla line above it gives the gist). */
/** Bangla mode folds long technical English away. `translated`: the text has a Bangla version, so it is simply shown. */
function EnDetail({ bn, translated, className, children }: { bn: boolean; translated?: boolean; className: string; children: React.ReactNode }) {
  if (!bn || translated) return <div className={className}>{children}</div>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold text-slate-600 w-fit" lang="bn">ইংরেজিতে পুরো ব্যাখ্যা</summary>
      <div lang="en" className={`mt-1 ${className}`}>{children}</div>
    </details>
  );
}

/** One Bangla line per card that says, in plain words, whether a result is available. */
function BnStatus({ children }: { children: React.ReactNode }) {
  return (
    <p lang="bn" className="text-sm font-semibold text-ink bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
      {children}
    </p>
  );
}

function tierBadge(tier?: string) {
  const t = String(tier || 'normal').toLowerCase();
  if (t === 'severe' || t === 'critical' || t === 'extreme') return 'bg-red-600 text-white';
  if (t === 'warning' || t === 'high' || t === 'major') return 'bg-amber-500 text-white';
  if (t === 'watch' || t === 'moderate' || t === 'bankfull') return 'bg-sky-600 text-white';
  if (t === 'unknown') return 'bg-slate-200 text-slate-700';
  return 'bg-emerald-100 text-emerald-800';
}

function barColor(score: number) {
  if (score >= 75) return 'bg-red-600';
  if (score >= 50) return 'bg-amber-500';
  if (score >= 28) return 'bg-sky-500';
  return 'bg-emerald-500';
}

export function ForecastSuiteCards({ region, activeModule, lang = 'en' }: ForecastSuiteCardsProps) {
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const measured = (ha?: number | null) => (ha == null ? tt('not measured', 'মাপা হয়নি') : `${ha} ha`);
  // English-only detail blocks are marked so screen readers switch voice in Bangla mode
  const enOnly = bn ? 'en' : undefined;
  const [canal, setCanal] = useState<any>(null);
  const [canalLoading, setCanalLoading] = useState(false);
  const [erosion2d, setErosion2d] = useState<any>(null);
  const [erosionLoading, setErosionLoading] = useState(false);

  useEffect(() => {
    if (!region) return;
    let cancelled = false;
    setCanalLoading(true);
    setErosionLoading(true);

    api.getCanalFillForecast(region.id)
      .then((d) => { if (!cancelled) setCanal(d); })
      .catch(() => { if (!cancelled) setCanal(null); })
      .finally(() => { if (!cancelled) setCanalLoading(false); });

    api.getErosion2D(region.id)
      .then((d) => { if (!cancelled) setErosion2d(d); })
      .catch(() => { if (!cancelled) setErosion2d(null); })
      .finally(() => { if (!cancelled) setErosionLoading(false); });

    return () => { cancelled = true; };
  }, [region?.id]);

  const isCanalPrimary = activeModule === 'canalwatch';
  const simple = useSimple();
  const erosionText = erosion2d?.status === 'available'
    ? [
        erosion2d.period ? tt(`From ${erosion2d.period[0]} to ${erosion2d.period[1]}.`, `${erosion2d.period[0]} থেকে ${erosion2d.period[1]}।`) : '',
        erosion2d.two_pictures_only
          ? tt(`About ${erosion2d.total_eroded_ha} hectares of land became water. Some of it may be higher river water, not erosion.`, `প্রায় ${erosion2d.total_eroded_ha} হেক্টর মাটি থেকে পানি হয়েছে। এর কিছুটা ভাঙন নয়, নদীর পানি বাড়াও হতে পারে।`)
          : tt(`The river took about ${erosion2d.total_eroded_ha} hectares of land, ${areaLike(erosion2d.total_eroded_ha)}.`, `নদী প্রায় ${erosion2d.total_eroded_ha} হেক্টর জমি ভেঙেছে, ${areaLike(erosion2d.total_eroded_ha, 'bn')}।`),
        tt(`New land: about ${erosion2d.total_accreted_ha} hectares.`, `নতুন চর: প্রায় ${erosion2d.total_accreted_ha} হেক্টর।`),
      ].filter(Boolean).join(' ')
    : '';
  const lost = canal?.detected_water_loss;
  const canalText = lost?.available
    ? tt(`From ${lost.before_date} to ${lost.after_date}, the water signal dropped on about ${Number(lost.water_lost_ha).toFixed(1)} hectares along mapped canals, ${areaLike(lost.water_lost_ha)}. About 1 in 3 places like this were real filling or plants. Check on the ground.`,
      `${lost.before_date} থেকে ${lost.after_date}: ম্যাপ করা খালের পাশে প্রায় ${Number(lost.water_lost_ha).toFixed(1)} হেক্টরে পানির সংকেত কমেছে, ${areaLike(lost.water_lost_ha, 'bn')}। এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা গাছপালা ছিল। মাঠে যাচাই করুন।`)
    : '';

  return (
    <div className="space-y-5">
      {/* 1. Flood information: HydroLens does not forecast floods; FFWC (BWDB) is the official source */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 grid place-items-center shrink-0">
            <Waves className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-ink">{tt('Flood information', 'বন্যার তথ্য')}</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {tt('HydroLens does not forecast floods. For river levels and flood warnings, use the official Flood Forecasting and Warning Centre (FFWC, BWDB). Check the update time on each page.',
                'HydroLens বন্যার পূর্বাভাস দেয় না। নদীর পানির উচ্চতা ও বন্যা সতর্কবার্তার জন্য সরকারি বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র (FFWC, পাউবো) দেখুন। প্রতিটি পাতায় হালনাগাদের সময় দেখে নিন।')}
            </p>
          </div>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 text-sm">
          {[
            { href: 'https://ffwc.gov.bd/app/observed-water-level', en: 'Observed water levels', bn: 'এখনকার পানির উচ্চতা' },
            { href: 'https://ffwc.gov.bd/app/forecast-water-level', en: 'Forecast water levels', bn: 'পানির উচ্চতার পূর্বাভাস' },
            { href: 'https://ffwc.gov.bd/app/ten-days-forecast', en: '10-day forecast', bn: '১০ দিনের পূর্বাভাস' },
            { href: 'https://ffwc.gov.bd/app/fifteen-days-forecast', en: '15-day forecast', bn: '১৫ দিনের পূর্বাভাস' },
          ].map((l) => (
            <li key={l.href}>
              <a href={l.href} target="_blank" rel="noopener noreferrer"
                 className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 font-semibold text-sky-800 hover:bg-sky-100">
                <span>{tt(l.en, l.bn)}</span>
                <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-600">
          {tt('In an emergency call 999. Flood warnings by phone: 1090 (free).', 'জরুরি প্রয়োজনে ৯৯৯ নম্বরে ফোন করুন। ফোনে বন্যা সতর্কবার্তা: ১০৯০ (বিনামূল্যে)।')}
        </p>
      </div>

      {/* 2. Automatic 2D Riverbank Erosion Map Card (when river scans / masks exist) */}
      {activeModule !== 'canalwatch' && (erosionLoading || erosion2d?.status === 'available') && (
        <div className={`bg-white border rounded-2xl p-5 shadow-sm space-y-3 ${!isCanalPrimary ? 'border-char-500/35 ring-1 ring-char-500/10' : 'border-emerald-950/10'}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-char-700 grid place-items-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                  {tt('Where the riverbank has been washed away', 'কোথায় নদীর তীর ভেঙেছে')}
                  <InfoTip text={tt('Finds where the river has eaten into the land across the whole area, and counts the homes and people behind the 5 fastest-moving bends.', 'পুরো এলাকায় নদী কোথায় জমি ভেঙেছে তা খোঁজে, আর সবচেয়ে দ্রুত সরতে থাকা ৫টি বাঁকের পেছনের ঘরবাড়ি ও মানুষ গোনে।')} />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tt('Comparing the riverbank line in satellite images over several years', 'কয়েক বছরের স্যাটেলাইট ছবিতে নদীর তীররেখা তুলনা')}
                  {erosion2d?.period ? ` · ${erosion2d.period[0]} → ${erosion2d.period[1]} (${erosion2d.span_years} yrs)` : ''}
                </p>
              </div>
            </div>
            {erosion2d?.status === 'available' && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-red-800 border border-red-200 font-bold">
                  {erosion2d.two_pictures_only ? tt('Land became water', 'মাটি থেকে পানি') : tt('Eroded', 'ভেঙেছে')}: {erosion2d.total_eroded_ha} ha
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                  {erosion2d.two_pictures_only ? tt('Water became land', 'পানি থেকে মাটি') : tt('New char', 'নতুন চর')}: {erosion2d.total_accreted_ha} ha
                </span>
              </div>
            )}
          </div>

          {erosionLoading ? (
            <div className="h-16 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
              {tt('Finding where the bank moved and who lives nearby…', 'তীর কোথায় সরেছে ও আশেপাশে কারা থাকেন তা খোঁজা হচ্ছে…')}
            </div>
          ) : (
            <>
              {bn && (
                <BnStatus>
                  {`${erosion2d.period ? `${erosion2d.period[0]} থেকে ${erosion2d.period[1]}: ` : ''}${erosion2d.two_pictures_only
                    ? `প্রায় ${erosion2d.total_eroded_ha} হেক্টর মাটি থেকে পানি এবং ${erosion2d.total_accreted_ha} হেক্টর পানি থেকে মাটি হয়েছে। মাত্র দুটি ছবির তুলনা: এর কিছুটা ভাঙন নয়, নদীর পানি কম-বেশি হওয়ার কারণে হতে পারে।`
                    : `প্রায় ${erosion2d.total_eroded_ha} হেক্টর তীর ভেঙেছে এবং ${erosion2d.total_accreted_ha} হেক্টর নতুন চর জেগেছে।`}`}
                </BnStatus>
              )}
              <EnDetail bn={bn} translated className="p-3 rounded-xl bg-orange-50/60 border border-orange-200/80 text-xs text-slate-800">
                {erosion2d.plain_summary}
              </EnDetail>
              <ListenButton lang={lang} about={tt('riverbank washed away', 'তীর ভাঙন')} text={erosionText} />
              {erosion2d.top_cutting_bends?.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {erosion2d.top_cutting_bends.map((b: any) => (
                    <div key={`${b.rank}-${b.lat}-${b.lon}`} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">{b.retreat_rate_m_yr == null ? tt(`Spot #${b.rank}`, `স্থান #${b.rank}`) : tt(`Bend #${b.rank} · ~${b.retreat_rate_m_yr} m/yr`, `বাঁক #${b.rank} · বছরে ~${b.retreat_rate_m_yr} মিটার`)}</span>
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-2xs">
                          -{b.eroded_ha} ha
                        </span>
                      </div>
                      <div className="text-xs text-slate-700">
                        {tt('Within 150 m', '১৫০ মিটারের মধ্যে')}: {tt('about', 'প্রায়')} <strong>{roundPeople(b.residents_at_risk).toLocaleString('en-US')}</strong> {tt('people', 'জন মানুষ')}{!simple && <> · {b.buildings_at_risk} {tt('mapped buildings', 'মানচিত্রে আঁকা ভবন')}</>}
                      </div>
                      {simple ? (
                        b.schools_at_risk > 0 && <div className="text-xs text-slate-700">{tt('Schools', 'স্কুল')}: {b.schools_at_risk}</div>
                      ) : (
                        <div className="text-2xs text-slate-500 font-mono">
                          {b.lat}°N, {b.lon}°E · {b.schools_at_risk} {tt('school(s)', 'স্কুল')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Canal Filling & Vegetation Choking Prediction Card */}
      <div className={`bg-white border rounded-2xl p-5 shadow-sm space-y-4 ${isCanalPrimary ? 'border-canal-500/35 ring-1 ring-canal-500/10' : 'border-emerald-950/10'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-800 grid place-items-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                {simple ? tt('Water in the canals', 'খালের পানি') : tt('Canal water: measured loss and 12-month outlook', 'খালের পানি: মাপা পরিবর্তন ও ১২ মাসের ধারণা')}
                {!simple && <InfoTip text={tt('Looks only along mapped canals (OpenStreetMap canal lines). The measured loss compares two images about a year apart. The outlook combines how the water changed since 2018, an experimental AI model and how built-up the area is.', 'শুধু ম্যাপ করা খাল বরাবর দেখে (ওপেনস্ট্রিটম্যাপ)। মাপা পরিবর্তন প্রায় এক বছরের ব্যবধানে দুই ছবি তুলনা করে। ধারণাটি ২০১৮ থেকে পানির পরিবর্তন, একটি পরীক্ষামূলক এআই মডেল ও এলাকা কতটা নির্মিত তা মিলিয়ে তৈরি।')} />}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {simple ? tt('Where the water signal along the canals dropped in the past year. Often it is only muddy water, so check on the ground.', 'গত বছরে খালের কোথায় পানির সংকেত কমেছে। অনেক সময় এটি শুধু ঘোলা পানি, তাই মাঠে যাচাই করুন।') : tt('First: where the canal water signal dropped in the past year (measured; often muddy water, so check on the ground). Then an experimental outlook for the next 12 months, which also picks up seasonal fields, sandbars and silt and has not been shown to pick out real filling.', 'প্রথমে: গত বছরে খালের কোথায় পানির সংকেত কমেছে (মাপা; প্রায়ই ঘোলা পানি, তাই মাঠে যাচাই করুন)। তারপর আগামী ১২ মাসের একটি পরীক্ষামূলক ধারণা, যাতে মৌসুমি জমি, চর ও পলিও ধরা পড়ে এবং আসল ভরাট আলাদা করতে পারে বলে প্রমাণিত নয়।')}
              </p>
              {!simple && <details className="mt-1.5 text-xs text-slate-600">
                <summary className="cursor-pointer font-bold text-teal-800">{tt('What the canal layers tell you, and how to use them', 'খালের স্তরগুলো কী বলে, কীভাবে ব্যবহার করবেন')}</summary>
                {bn && (
                  <ul lang="bn" className="mt-1 ml-4 list-disc space-y-1">
                    <li><b>পানির সংকেত কমেছে</b> (এই কার্ডের উপরের ঘর): প্রায় এক বছরের ব্যবধানে দুই ছবির মধ্যে ম্যাপ করা খালের ২০ মিটারের মধ্যে যেখানে পানির সংকেত কমেছে। হাতে যাচাই করা ৫০৯টি বিন্দুতে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল (বাকিগুলো বেশিরভাগ ঘোলা পানি)। কোথায় যাবেন তা বাছতে ব্যবহার করুন।</li>
                    <li><b>১২ মাসে পানি কমার ঝুঁকি</b> (পরীক্ষামূলক; মানচিত্রে কমলা/লাল): আগামী বছর কোথায় খালে পানি কম দেখা যেতে পারে। খনন, নিষ্কাশন ও বর্ষার জলাবদ্ধতা পরিকল্পনায় কাজে লাগে। এটি অবৈধ ভরাটকে পলি, মৌসুমি জমি বা চর থেকে আলাদা করতে পারে না।</li>
                    <li><b>পুকুর / জলাভূমির পানি হারানোর তালিকা</b> (মানচিত্রে বেগুনি): জলপথের পাশের পুকুর ও জলাভূমি (০.৩–১০০ হেক্টর), যা গত বছর বেশিরভাগ সময় পানি ছিল কিন্তু এরপর প্রায় পানি নেই। উচ্চ-রেজোলিউশনের ছবিতে যাচাইয়ে “জোরালো” চিহ্নের ১০টির প্রায় ৭টি এবং “সম্ভাব্য” চিহ্নের ১০টির প্রায় ৪টি আসল ভরাট বা উদ্ভিদে ঢাকা ছিল; তাই জোরালোগুলো আগে দেখুন। এটি পরিদর্শনের তালিকা, প্রমাণ নয়।</li>
                    <li><b>কীভাবে কাজে লাগে:</b> সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর ও পাউবো সব খাল-পুকুর না খুঁজে একটি ক্রমানুসার তালিকা থেকে শুরু করতে পারে। পুকুর ও জলাভূমির মতো প্রাকৃতিক জলাধার খেলার মাঠ, উন্মুক্ত স্থান, উদ্যান ও প্রাকৃতিক জলাধার সংরক্ষণ আইন ২০০০ দ্বারা সুরক্ষিত, আর এগুলো হারালে শহরে জলাবদ্ধতা বাড়ে। প্রায় ৩০ মিটারের চেয়ে সরু খাল বিনামূল্যের ১০ মিটার স্যাটেলাইটে নির্ভরযোগ্যভাবে বোঝা যায় না।</li>
                  </ul>
                )}
                <ul lang={enOnly} className={bn ? 'hidden' : 'mt-1 ml-4 list-disc space-y-1'}>
                  <li>
                    <b>Water signal dropped</b> (this card, top box): where the water signal fell between two images about a year
                    apart, within 20 m of mapped canals. On 509 hand-checked points about 1 in 3 such places were real filling or
                    plant cover (most others were muddy water). Use it to pick places to visit.
                  </li>
                  <li>
                    <b>12-mo water-shrink risk</b> (experimental; orange/red map patches): where satellites may see less canal
                    water next year. Good for planning dredging, drainage and monsoon water-logging checks, because shrinking water
                    area means less room for rain run-off. It does not tell illegal filling apart from silt, seasonal fields or sandbars.
                  </li>
                  <li>
                    <b>Pond / wetland water-loss candidates</b> (purple map patches): ponds and wetlands (0.3–100 ha) along waterways
                    that were water most of last year and have barely been water since, on every optical and radar image. In
                    high-resolution image checks, about 7 in 10 &quot;strong&quot; and 4 in 10 &quot;possible&quot; signs were real filling or plant
                    choking, so start with the strong ones and treat all of them as places to check, not as proof. After each monsoon
                    every spot is looked at again: water coming back makes filling less likely.
                  </li>
                  <li>
                    <b>How this helps:</b> city corporations, RAJUK, the Department of Environment and BWDB can start from a ranked
                    short list instead of searching every canal and pond. Natural water bodies such as ponds and wetlands are protected under the Playground, Open Space, Park and
                    Natural Water Reservoir Conservation Act 2000, and losing them worsens urban flooding. Narrow canals under about 30 m wide are below what
                    the free 10 m satellites can judge reliably.
                  </li>
                </ul>
              </details>}
            </div>
          </div>

          {!simple && canal?.status === 'available' && (
            <div className="flex flex-wrap items-center gap-2">
              {canal.osm_corridor_masked && (
                <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-2xs font-bold">
                  {tt('Only along mapped canals', 'শুধু ম্যাপ করা খাল বরাবর')}
                </span>
              )}
              {canal.forecast_status === 'experimental' && (
                <span
                  className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-2xs font-bold"
                  title={`On ${canal.forecast_validation?.points_checked ?? 81} hand-checked canal points the 12-month outlook scored ${canal.forecast_validation?.auc_real_vs_water_and_fields ?? 0.45} at telling real filling from water and fields (0.5 = a guess).`}
                >
                  {tt('12-month outlook: experimental', '১২ মাসের ধারণা: পরীক্ষামূলক')}
                </span>
              )}
              <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold capitalize ${tierBadge(canal.overall_risk_tier)}`}>
                {tt('Outlook', 'ধারণা')}: {bn ? TIER_BN[String(canal.overall_risk_tier || '').toLowerCase()] || canal.overall_risk_tier : canal.overall_risk_tier} · {Math.round(canal.overall_risk_score)}/100
              </span>
            </div>
          )}
        </div>

        {canalLoading ? (
          <div className="h-24 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
            {tt('Calculating the canal water check…', 'খালের পানির হিসাব করা হচ্ছে…')}
          </div>
        ) : canal?.status === 'available' ? (
          <>
            {bn && (
              <BnStatus>
                {canal.detected_water_loss?.available
                  ? `${canal.detected_water_loss.before_date} থেকে ${canal.detected_water_loss.after_date}: ম্যাপ করা খালের পাশে প্রায় ${Number(canal.detected_water_loss.water_lost_ha).toFixed(2)} হেক্টরে পানির সংকেত কমেছে। যাচাইয়ে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল; বাকিগুলো ঘোলা পানি। মাঠে যাচাই করুন। `
                  : 'এই খালে প্রায় এক বছরের ব্যবধানে দুটি ছবির তুলনা এখনো নেই। '}
                {!simple && '১২ মাসের ধারণাটি পরীক্ষামূলক, আসল ভরাট আলাদা করতে পারে বলে প্রমাণিত নয়।'}
              </BnStatus>
            )}
            {canalText && <ListenButton lang={lang} about={tt('canal water', 'খালের পানি')} text={canalText} />}
            {canal.detected_water_loss?.available && (
              <div className="p-3.5 rounded-xl bg-white border-2 border-teal-300 space-y-1">
                <div className="text-2xs font-bold text-teal-800">
                  {tt('Water signal dropped along mapped canals', 'ম্যাপ করা খালের পাশে পানির সংকেত কমেছে')} · {canal.detected_water_loss.before_date} → {canal.detected_water_loss.after_date}
                </div>
                <div className="text-lg font-extrabold text-slate-900">
                  {Number(canal.detected_water_loss.water_lost_ha).toFixed(2)} ha
                  <span className="text-xs font-semibold text-slate-600"> · {tt('about', 'প্রায়')} {Math.round(Number(canal.detected_water_loss.water_lost_katha))} {tt('katha', 'কাঠা')}</span>
                </div>
                <div className="text-sm text-slate-700">{areaLike(canal.detected_water_loss.water_lost_ha, lang)}</div>
                <div className="text-xs text-slate-600 leading-relaxed">
                  {bn ? 'মাপা পরিবর্তন, পূর্বাভাস নয়। হাতে যাচাই করা ৫০৯টি বিন্দুতে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল; বাকিগুলো বেশিরভাগ ঘোলা পানি। মাঠে যাচাইয়ের তালিকা হিসেবে ব্যবহার করুন, ভরাটের প্রমাণ হিসেবে নয়। মানচিত্রের পাশের বড় সংখ্যাটি পুরো এলাকায় যেখানে পানি আর দেখা যায়নি তা গোনে; এটি শুধু খালের কিনারা যেখানে সংকেত অনেক কমেছে।' : <>
                  Measured, not forecast. On {canal.detected_water_loss.validation?.points_checked ?? 509} hand-checked points, about 1 in 3
                  places like this were real filling or plant cover; most others were still water that looked muddy. Use it as a list of
                  places to check on the ground, not as proof of filling. The map panel's larger figure counts every spot in the
                  whole area where water was no longer seen; this one counts only canal edges where the water signal fell sharply.
                  </>}
                </div>
              </div>
            )}

            {!simple && <EnDetail bn={bn} className="p-3 rounded-xl bg-teal-50/60 border border-teal-200/80 text-xs text-slate-800 leading-relaxed">
              {canal.plain_summary}
            </EnDetail>}

            {!simple && (canal.narrowing_rate_basis || canal.change_signal_source) && (
              <EnDetail bn={bn} translated className="text-xs text-slate-600 space-y-0.5">
                {canal.narrowing_rate_basis && (
                  <div>
                    <strong>{tt('Narrowing rate', 'সরু হওয়ার হার')}:</strong> {canal.narrowing_rate_ha_yr != null ? `${canal.narrowing_rate_ha_yr} ha/yr · ` : ''}
                    {canal.narrowing_rate_basis}
                  </div>
                )}
                {canal.change_signal_source && (
                  <div>
                    <strong>{tt('Fill and plant evidence', 'ভরাট ও উদ্ভিদের প্রমাণ')}:</strong> {canal.change_signal_source}
                    {canal.short_interval_pairs_excluded_from_rate
                      ? ` · ${canal.short_interval_pairs_excluded_from_rate} short-interval screen(s) not used for rates`
                      : ''}
                  </div>
                )}
              </EnDetail>
            )}

            {!simple && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    {tt('Bare ground / possible fill signal', 'খোলা মাটি / সম্ভাব্য ভরাটের সংকেত')}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(canal.earth_fill_risk_tier)}`}>
                    {Math.round(canal.earth_fill_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.earth_fill_risk_score)}`} style={{ width: `${Math.min(100, canal.earth_fill_risk_score)}%` }} />
                </div>
                <div className="text-xs text-slate-500">
                  {tt('Along the canal', 'খাল বরাবর')}: <strong>{measured(canal.drivers?.latest_bare_fill_ha)}</strong>
                  {canal.ml_fill_prob_pct != null
                    ? tt(` · experimental model: ${canal.ml_fill_prob_pct}% chance this water shrinks within ~12 months of the ${canal.latest_scan_date} scan`, ` · পরীক্ষামূলক মডেল: ${canal.latest_scan_date} পর্যবেক্ষণের ~১২ মাসের মধ্যে পানি কমার সম্ভাবনা ${canal.ml_fill_prob_pct}%`)
                    : ''}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-emerald-700" />
                    {tt('Plants / hyacinth signal', 'উদ্ভিদ / কচুরিপানার সংকেত')}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(canal.vegetation_choking_risk_tier)}`}>
                    {Math.round(canal.vegetation_choking_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.vegetation_choking_risk_score)}`} style={{ width: `${Math.min(100, canal.vegetation_choking_risk_score)}%` }} />
                </div>
                <div className="text-xs text-slate-500">
                  {tt('Along the canal', 'খাল বরাবর')}: <strong>{measured(canal.drivers?.latest_vegetation_blockage_ha)}</strong>
                  {canal.ml_choke_prob_pct != null
                    ? tt(` · experimental model: ${canal.ml_choke_prob_pct}% chance of more plants within ~12 months of the ${canal.latest_scan_date} scan`, ` · পরীক্ষামূলক মডেল: ~১২ মাসে উদ্ভিদ বাড়ার সম্ভাবনা ${canal.ml_choke_prob_pct}%`)
                    : ''}
                </div>
              </div>
            </div>}

            {!simple && canal.not_measured?.length > 0 && (
              <p role="note" className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs text-amber-950">
                {tt('Not measured here, so the real risk may be higher: ', 'এখানে মাপা যায়নি, তাই আসল ঝুঁকি আরও বেশি হতে পারে: ')}
                {canal.not_measured.map((k: string) => tt(...(NOT_MEASURED[k] || [k, k]))).join(', ')}.
              </p>
            )}
            {!simple && canal.projections?.length > 0 && (
              <div className="text-2xs text-slate-500">
                <strong>{tt('Scenarios, not forecasts:', 'সম্ভাব্য দৃশ্য, পূর্বাভাস নয়:')}</strong> {tt('the past loss rate carried forward. The ranges are a rough guide and have not been tested.', 'আগের হারে চললে কী হতে পারে। সীমাগুলো মোটামুটি ধারণা, পরীক্ষিত নয়।')}
              </div>
            )}
            {!simple && canal.projections?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                {canal.projections.map((p: any) => (
                  <div key={p.horizon} className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                    <div className="text-2xs font-bold text-emerald-800">{bn ? (p.horizon === '6_months' ? 'আগের হারে চললে ৬ মাসে' : 'আগের হারে চললে ১ বছরে') : p.label}</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      -{Number(p.projected_loss_ha).toFixed(2)} ha
                    </div>
                    <div className="text-2xs text-slate-600">
                      ~{p.projected_loss_katha} {tt('katha', 'কাঠা')} · {tt('rough range', 'মোটামুটি সীমা')} {p.band_ha?.[0]}–{p.band_ha?.[1]} ha
                    </div>
                  </div>
                ))}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="text-2xs font-bold text-slate-600">{tt('Time to 25% loss (scenario)', '২৫% কমতে কত সময় (দৃশ্য)')}</div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {canal.estimated_years_to_25pct_loss != null ? `${canal.estimated_years_to_25pct_loss} yrs` : canal.narrowing_rate_ha_yr == null ? tt('Not known', 'জানা নেই') : 'Slow / Stable'}
                  </div>
                  <div className="text-2xs text-slate-500">
                    {canal.multiyr_sentinel2_dates ? `${canal.multiyr_sentinel2_dates} S2 (${canal.multiyr_sentinel2_span})` : `${canal.analyses_used} scan(s)`}
                  </div>
                </div>
              </div>
            )}

            {canal.top_hotspots?.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-500">
                  {tt('Places to inspect first', 'আগে যেখানে পরিদর্শন করবেন')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {canal.top_hotspots.slice(0, 4).map((hs: any) => (
                    <div key={`${hs.rank}-${hs.lat}-${hs.lon}`} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">#{hs.rank} </span>
                        <span className="text-slate-700">
                          {hs.threat_type === 'earth_or_built_fill'
                            ? tt('Bare ground (possible fill)', 'খোলা মাটি (সম্ভাব্য ভরাট)')
                            : hs.threat_type === 'vegetation_choking'
                              ? tt('Plants', 'উদ্ভিদ')
                              : tt('Water no longer seen', 'পানি আর দেখা যায়নি')}
                        </span>
                        {hs.lat != null && hs.lon != null && (
                          <div className="text-2xs text-slate-500">
                            {!simple && <span className="font-mono">{hs.lat}°N, {hs.lon}°E · </span>}
                            {hs.area_katha} {tt('katha', 'কাঠা')}
                          </div>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(hs.risk_score >= 70 ? 'critical' : hs.risk_score >= 45 ? 'high' : 'moderate')}`}>
                        {!simple ? Math.round(hs.risk_score) : hs.risk_score >= 70 ? tt('Look first', 'আগে দেখুন') : hs.risk_score >= 45 ? tt('Look next', 'এরপর দেখুন') : tt('Look later', 'পরে দেখুন')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200/70">
            {bn ? 'এই এলাকার খালের হিসাব এখন পাওয়া যাচ্ছে না। আগে একটি স্যাটেলাইট পর্যবেক্ষণ চালাতে হবে।' : (canal?.notice || 'Run a satellite scan first to see canal water changes here.')}
          </div>
        )}
      </div>
    </div>
  );
}
