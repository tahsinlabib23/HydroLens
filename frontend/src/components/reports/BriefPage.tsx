/** @jsxImportSource react */
// The printed page shows both languages, so it does not pass through src/i18n.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { say, toBangla } from '../../i18n/localise';
import type { AnalysisSummary, ModuleId, RegionItem } from '../../types/canalwatch';
import { HydroLensLogo } from '../layout/HydroLensLogo';
import { LegendMark } from '../map/workspace/LegendMark';
import { LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { satelliteName } from '../review/satelliteName';
import { areaOnPaper, dayInBoth, digits, siteAddress, type Both } from './briefText.ts';
import { comparedWords } from './comparedWords.ts';
import { PlacePicture } from './PlacePicture';

interface BriefPageProps {
  /** the place with its names as the server has them, in both languages */
  region: RegionItem;
  module: ModuleId;
  check: AnalysisSummary | null;
  shapes: GeoJSON.FeatureCollection | null;
  /** the marks could not be loaded: an empty picture must not read as "nothing was found" */
  marksMissing?: boolean;
  onDrawn: () => void;
}

/** A4 at 96 dots per inch, and what is left of its height inside the margins, with a little to spare. */
const PAPER_WIDTH = 794;
const PRINT_HEIGHT = 1012;

const nationwide = /Nationwide/i;
/** The districts have no Bangla name on the server; the app's own dictionary knows them. */
const banglaOf = (own: string | null | undefined, english: string) => own || (/[A-Za-z]/.test(toBangla(english)) ? null : toBangla(english));
const joined = (...parts: Array<string | null | undefined>) => parts.filter((p) => p && !nationwide.test(p)).join(', ');

/** The one A4 page: 186 by 273 millimetres inside its margins. On a phone the same text runs in one column. */
export function BriefPage({ region, module, check, shapes, marksMissing = false, onDrawn }: BriefPageProps) {
  const canal = module === 'canalwatch';
  const today = dayInBoth(new Date().toISOString())!;
  const before = dayInBoth(check?.before?.datetime);
  const after = dayInBoth(check?.after?.datetime);
  const compared = check ? comparedWords(check) : null;
  const loss = areaOnPaper(check?.metrics?.water_to_land_change);
  const gain = areaOnPaper(check?.metrics?.new_water_extent);
  const site = siteAddress(window.location.host);
  const nameBn = region.label_bn || region.label;
  const satellites = check ? [...new Set([satelliteName(check.before || {}), satelliteName(check.after || {}), ...(check.fusion?.used_sar === true ? ['Sentinel-1'] : [])])].join(', ') : null;

  const credit = check ? creditOf(check) : 'Contains modified Copernicus Sentinel data 2026';

  const paper = useRef<HTMLElement>(null);
  const [fit, setFit] = useState(1);
  // from this width on the preview has the measures of the paper, so it tells whether a long name needs smaller print
  useLayoutEffect(() => {
    const page = paper.current;
    if (!page || page.clientWidth < PAPER_WIDTH) return;
    const used = [...page.children].reduce((sum, part) => sum + part.getBoundingClientRect().height + parseFloat(getComputedStyle(part).marginTop || '0'), 0);
    setFit(Math.min(1, PRINT_HEIGHT / used));
  }, [region.id, check?.id]);

  return (
    <article
      ref={paper}
      lang="en"
      style={{ '--fit': fit } as CSSProperties}
      className="flex flex-col bg-white p-6 text-[12.5px] leading-[1.42] text-accent-ink [print-color-adjust:exact] [&_[lang=bn]]:leading-[1.52] max-sm:text-sm sm:min-h-[1122px] sm:p-[45px] print:min-h-0 print:p-0 print:[zoom:var(--fit)]"
    >
      <header className="flex items-start justify-between gap-6 border-b border-accent-ink pb-2.5">
        <div className="flex items-center gap-2.5">
          <HydroLensLogo className="h-9 w-9 shrink-0" />
          <div className="leading-tight">
            <p className="text-lg font-extrabold tracking-[-0.01em]">HydroLens</p>
            <p className="text-[11px] text-shoal">
              Satellite checks of rivers, canals and ponds
              <span aria-hidden="true" className="mx-1.5 max-sm:hidden">
                /
              </span>
              <span lang="bn" className="max-sm:block">
                নদী, খাল ও পুকুরের স্যাটেলাইট পর্যবেক্ষণ
              </span>
            </p>
          </div>
        </div>
        <p className="shrink-0 pt-1 text-right text-[11px] leading-[1.5] text-shoal">
          Printed {today.en}
          <span lang="bn" className="block">
            ছাপার তারিখ {today.bn}
          </span>
        </p>
      </header>

      <Pair className="mt-3.5 !gap-y-1.5">
        <div>
          <h3 className="text-[25px] font-extrabold leading-[1.15] tracking-[-0.02em]">{region.label_en || region.label}</h3>
          <p className="mt-1 text-[13px] text-shoal">{joined(region.upazila, region.district)}</p>
        </div>
        <div lang="bn">
          <h3 className="text-[23px] font-bold leading-[1.3]">{nameBn}</h3>
          <p className="mt-0.5 text-[13px] text-shoal">{joined(banglaOf(region.upazila_bn, region.upazila), banglaOf(region.district_bn, region.district))}</p>
        </div>
      </Pair>

      <div className="mt-3.5 grid gap-x-6 gap-y-5 sm:grid-cols-[minmax(0,430px)_minmax(0,1fr)]">
        <figure>
          <PlacePicture
            region={region}
            shapes={shapes}
            aspect={1.36}
            dots={1290}
            pen={2.1}
            alt={say(`${region.label_en || region.label} from above with the marked areas`, `উপর থেকে ${nameBn}, চিহ্নিত জায়গাসহ`)}
            scaleWords={(km) => say(`${km} km`, digits(`${km} কিমি`))}
            onDrawn={onDrawn}
          />
          <figcaption className="mt-1.5 text-[10.5px] leading-[1.45] text-shoal">
            Background: Sentinel-2, February 2026. {!check ? '' : marksMissing ? 'The marks could not be loaded and are missing from this picture.' : 'The marks are from the dates given here.'}
            <span lang="bn" className="block">
              পেছনের ছবি: Sentinel-2, ফেব্রুয়ারি ২০২৬। {!check ? '' : marksMissing ? 'চিহ্নগুলো আনা যায়নি, তাই এই ছবিতে নেই।' : 'চিহ্নগুলো এখানে দেওয়া তারিখের।'}
            </span>
          </figcaption>
        </figure>
        {check ? (
          <div className="flex flex-col gap-3.5">
            {before && after && (
              <div>
                <p className="text-[15px] font-extrabold leading-snug tracking-[-0.01em]">
                  {before.en} <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span> {after.en}
                </p>
                <p lang="bn" className="text-[13px] font-bold leading-relaxed">
                  {before.bn} → {after.bn}
                </p>
              </div>
            )}
            <Figure
              kind="loss"
              area={loss}
              name={{ en: 'Water became land', bn: 'পানি থেকে মাটি' }}
              means={canal ? { en: 'canal or pond filled, or shrinking', bn: 'খাল বা পুকুর ভরাট বা সরু হওয়া' } : { en: 'new sandbar or char land', bn: 'নতুন চর' }}
            />
            <Figure
              kind="gain"
              area={gain}
              name={{ en: 'Land became water', bn: 'মাটি থেকে পানি' }}
              means={
                canal ? { en: 'new water or waterlogging', bn: 'নতুন পানি বা জলাবদ্ধতা' } : { en: 'riverbank or sandbar washed away, or flooding', bn: 'তীর বা চর ভাঙন, বা জলাবদ্ধতা' }
              }
            />
          </div>
        ) : (
          <div className="self-center border-l-2 border-shoal/40 pl-4">
            <p className="text-sm font-bold">No satellite check is saved for this place yet.</p>
            <p lang="bn" className="mt-1 text-sm">
              এই এলাকার কোনো স্যাটেলাইট পর্যবেক্ষণ এখনো নেই।
            </p>
          </div>
        )}
      </div>

      <Pair className="mt-4">
        <div>
          <Heading>What it means</Heading>
          <p>{check ? 'Two satellite pictures were compared. The marks show where water and land differ, not why.' : 'No satellite pictures of this place have been compared yet, so this page says nothing about change.'}{compared && ` ${compared.en}`}</p>
          <Heading className="mt-3">What to do next</Heading>
          <Steps>
            <li>Visit the place or ask someone local, and take photos.</li>
            <li>Send what you find with “Report” in HydroLens{site && ` (${site})`}.</li>
            <li>
              {canal
                ? 'If a canal, pond or wetland is being filled, tell the upazila office, the city corporation, RAJUK, the Department of Environment or BWDB.'
                : 'If a riverbank is breaking near homes, tell the upazila office and BWDB.'}
            </li>
            <li>For floods, follow official FFWC and BWDB warnings.</li>
          </Steps>
        </div>
        <div lang="bn">
          <Heading>এর মানে কী</Heading>
          <p>{check ? 'দুটি স্যাটেলাইট ছবি তুলনা করা হয়েছে। কোথায় পানি ও মাটি বদলেছে চিহ্নগুলো তা দেখায়, কেন বদলেছে তা নয়।' : 'এই এলাকার স্যাটেলাইট ছবি এখনো তুলনা করা হয়নি, তাই কী বদলেছে এই পাতা থেকে জানা যাবে না।'}{compared && ` ${digits(compared.bn)}`}</p>
          <Heading className="mt-3">এখন কী করবেন</Heading>
          <Steps>
            <li>সরেজমিনে দেখুন বা স্থানীয় কাউকে জিজ্ঞেস করুন, এবং ছবি তুলুন।</li>
            <li>যা দেখলেন তা হাইড্রোলেন্সের “জানান” বোতাম দিয়ে পাঠান{site && ` (${site})`}।</li>
            <li>
              {canal
                ? 'খাল, পুকুর বা জলাশয় ভরাট হলে উপজেলা অফিস, সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর বা পানি উন্নয়ন বোর্ডকে জানান।'
                : 'বাড়ির কাছে নদী ভাঙলে উপজেলা অফিস ও পানি উন্নয়ন বোর্ডকে জানান।'}
            </li>
            <li>বন্যার জন্য সরকারি বন্যা পূর্বাভাস কেন্দ্র (FFWC) ও পানি উন্নয়ন বোর্ডের সতর্কতা মেনে চলুন।</li>
          </Steps>
        </div>
      </Pair>

      <Pair className="mt-4 border-y-2 border-place py-2.5">
        <p>
          <strong>Early warning only.</strong> Made from free satellite images; not yet checked on the ground. It is not an official flood warning, a legal boundary or proof of who did what.
        </p>
        <p lang="bn">
          <strong>এটি শুধু প্রাথমিক সতর্কতা।</strong> বিনামূল্যের স্যাটেলাইট ছবি থেকে তৈরি, মাঠে যাচাই করা হয়নি। এটি সরকারি বন্যা সতর্কতা, আইনি সীমানা বা কারও দোষের প্রমাণ নয়।
        </p>
      </Pair>

      <footer className="mt-auto pt-3 text-[10.5px] leading-[1.5] text-shoal">
        <p>
          {satellites && `Pictures compared: ${satellites}. `}{credit}. {check && `Areas are estimates from pictures with dots of about ${dotSize(check)} m, not a land survey. `} 1 decimal ≈ 40.47 m², 1 katha ≈ 66.9 m² (Ministry of Land; local records can differ).
        </p>
        {check && <p className="tabular mt-0.5">Check {check.id}</p>}
      </footer>
    </article>
  );
}

/** The background is Sentinel-2 of 2026; the compared pictures are credited by their own satellite and year. */
function creditOf(check: AnalysisSummary): string {
  const scenes = [check.before, check.after].filter((s) => s?.datetime);
  const isLandsat = (s: (typeof scenes)[number]) => Boolean(s?.collection?.startsWith('landsat'));
  const years = (of: typeof scenes, more: string[] = []) => [...new Set([...of.map((s) => String(s!.datetime).slice(0, 4)), ...more])].sort().join(', ');
  const landsat = scenes.filter(isLandsat);
  return [`Contains modified Copernicus Sentinel data ${years(scenes.filter((s) => !isLandsat(s)), ['2026'])}`, landsat.length ? `Landsat pictures ${years(landsat)} courtesy of the U.S. Geological Survey` : ''].filter(Boolean).join('. ');
}
/** Metres on the ground of one dot of the compared pictures. */
const dotSize = (check: AnalysisSummary): number => Math.round(Number((check as any).analysis_grid?.pixel_size_m)) || (check.before?.collection?.startsWith('landsat') ? 30 : 10);

/** English on the left, Bangla on the right; below each other on a phone. */
const Pair = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={`grid gap-x-8 gap-y-4 sm:grid-cols-2 ${className}`}>{children}</section>;
const Heading = ({ children, className = '' }: { children: ReactNode; className?: string }) => <h4 className={`mb-1 text-[15px] font-extrabold leading-snug ${className}`}>{children}</h4>;
const Steps = ({ children }: { children: ReactNode }) => <ol className="list-decimal space-y-0.5 pl-[18px] [&:lang(bn)]:[list-style-type:bengali] marker:font-bold">{children}</ol>;

function Figure({ kind, area, name, means }: { kind: 'loss' | 'gain'; area: ReturnType<typeof areaOnPaper>; name: Both; means: Both }) {
  return (
    <div className="border-t border-shoal/30 pt-2.5">
      <div className="flex items-start gap-2">
        <span className="mt-0.5">
          <LegendMark {...LOSS_AND_GAIN[kind]} />
        </span>
        <p className="text-[12.5px] font-bold max-sm:text-sm">
          {name.en}
          <span lang="bn" className="ml-1.5 whitespace-nowrap">
            {name.bn}
          </span>
        </p>
      </div>
      {area ? (
        <>
          <p className="tabular mt-1.5 text-[30px] font-extrabold leading-none tracking-[-0.02em]">
            {area.hectares}
            <span className="ml-1.5 text-[13px] font-semibold tracking-normal">hectares</span>
            <span lang="bn" className="ml-2.5 text-[13px] font-semibold tracking-normal">
              {digits(area.hectares)} হেক্টর
            </span>
          </p>
          <p className="tabular mt-1.5 text-[11px] text-shoal">
            {area.local.en}
            <span lang="bn" className="block">
              {area.local.bn}
            </span>
          </p>
        </>
      ) : (
        <p className="mt-1.5">
          Not measured. <span lang="bn">মাপা হয়নি।</span>
        </p>
      )}
      <p className="mt-1 text-[11px] leading-[1.45] text-shoal">
        {means.en}
        <span aria-hidden="true"> / </span>
        <span lang="bn">
          {means.bn}
        </span>
      </p>
    </div>
  );
}
