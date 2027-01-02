import { localise, say } from '../../i18n/localise.ts';
import { liveFeatureRole, longDate } from '../../utils/format.ts';
import type { LayerKey, ModuleId, ObservationItem, RegionItem } from '../../types/canalwatch';
import { bankRiskTest, erosionChanceTest, markOf, rightInTen, words } from './layerCatalog.ts';
import { inTen, lengthLike } from '../../utils/everyday.ts';
import { peopleRange } from './peopleRange.ts';
import type { FeatureAction, FeatureCard, MapPick } from './mapTypes';

/**
 * What the map says about a thing that was pressed (cardFor) or pointed at (hoverText), in the page language.
 *
 * Everything comes from the properties the server sends with a shape. A value that is missing or unreadable is left out:
 * a card never shows "undefined", and never a 0 that nobody measured. The texts are plain text; React escapes them.
 */
export type FeatureKind = MapPick['layer'] | 'scan-box';

/** What the shape itself does not know. */
export interface CardContext {
  module?: ModuleId;
  /** the open satellite check: a full record or one from the short list */
  check?: { id: string; before?: { datetime?: string }; after?: { datetime?: string }; after_datetime?: string | null } | null;
  /** number of the shape in the check's own list; without it properties._cw_idx is used */
  index?: number;
  /** the whole collection the shape belongs to, for its metadata (test results, year of the borders) */
  collection?: any;
  /** simple view: no scores of the models, no test figures */
  simple?: boolean;
  /** Bangla name of an upazila or union: the borders only have the English one */
  nameBn?: string | null;
}

type Fact = [label: string, value: string];

// ---------------------------------------------------------------- reading the server's values

const NO_VALUE = /^(|undefined|null|none|nan|nodata|unknown)$/i;

const textOf = (value: unknown): string => {
  if (typeof value !== 'string' && !Number.isFinite(value)) return '';
  const text = String(value).trim();
  return NO_VALUE.test(text) ? '' : text;
};

const numberOf = (value: unknown): number | null => {
  const text = textOf(value);
  return text !== '' && Number.isFinite(Number(text)) ? Number(text) : null;
};

/** Only a web address may become a link. */
const webLink = (url: unknown, label: string): FeatureCard['link'] => (/^https?:\/\//i.test(textOf(url)) ? { href: textOf(url), label } : undefined);

const inPageLanguage = (en: unknown, bn?: unknown): string => {
  const english = textOf(en) || textOf(bn);
  return say(english, textOf(bn) || String(localise(english)));
};

const plain = (value: unknown): string => inPageLanguage(textOf(value).replaceAll('_', ' '));

// ---------------------------------------------------------------- numbers with their units

const digits = (n: number, decimals = 0) => n.toLocaleString('en-US', { maximumFractionDigits: decimals });

const withUnit = (value: unknown, en: string, bn: string, decimals = 0): string => {
  const n = numberOf(value);
  return n === null ? '' : words(`${digits(n, decimals)}${en}`, `${digits(n, decimals)}${bn}`);
};

const metres = (value: unknown, decimals = 0) => withUnit(value, ' m', ' মিটার', decimals);
const squareMetres = (value: unknown) => withUnit(value, ' m²', ' বর্গমিটার');
const metresAYear = (value: unknown) => {
  const n = numberOf(value);
  return n === null ? '' : words(`${n.toFixed(1)} m a year`, `বছরে ${n.toFixed(1)} মিটার`);
};
const percent = (value: unknown, decimals = 0) => withUnit(value, '%', '%', decimals);
const share = (value: unknown) => {
  const n = numberOf(value);
  return n === null ? '' : percent(100 * n);
};
const counted = (value: unknown, one: string, many: string, bn: string): string => {
  const n = numberOf(value);
  return n === null ? '' : words(`${digits(n)} ${n === 1 ? one : many}`, `${digits(n)}${bn}`);
};

const hectaresOf = (p: any): number | null => {
  const m2 = numberOf(p.area_m2);
  return numberOf(p.area_hectares) ?? (m2 === null ? null : m2 / 10000);
};

/** "1.42 ha", for the small label on the largest marked spots. Empty when the server sent no area. */
export function spotArea(properties: any): string {
  const ha = hectaresOf(properties || {});
  if (ha === null) return '';
  const size = ha >= 10 ? ha.toFixed(1) : ha.toFixed(2);
  return words(`${size} ha`, `${size} হেক্টর`);
}

/** Under a tenth of a hectare, square metres say more than "0.02 ha". */
const sizeOf = (p: any): string => {
  const ha = hectaresOf(p);
  return ha !== null && ha < 0.1 ? squareMetres(numberOf(p.area_m2) ?? ha * 10000) : spotArea(p);
};

function areaFacts(p: any): Fact[] {
  const local = [
    withUnit(p.area_decimal_estimate, ' decimals', ' শতাংশ', 1),
    withUnit(p.area_katha_estimate, ' katha', ' কাঠা', 1),
  ].filter(Boolean);
  return facts([
    [words('Area', 'আয়তন'), sizeOf(p)],
    [words('In local units, about', 'দেশি মাপে, প্রায়'), local.join(words(' or ', ' বা '))],
  ]);
}

const facts = (all: Fact[]): Fact[] => all.filter(([, value]) => value !== '');
const sentences = (...all: Array<string | false | null | undefined>): string | undefined => all.filter(Boolean).join(' ') || undefined;
const line = (...parts: string[]): string => parts.filter(Boolean).join(' · ');
const ZOOM: FeatureAction = { do: 'zoom' };
const REPORT: FeatureAction = { do: 'report' };

// ---------------------------------------------------------------- what the satellite check marked

const notProof = () => words('A sign, not proof. Please check on the ground.', 'এটি একটি চিহ্ন, প্রমাণ নয়। মাঠে গিয়ে যাচাই করুন।');

/** Plain names for the classes of the check (canalwatchai/analysis.py) and of the AI model (ml_classifier.py). */
const CLASS_NAMES: Record<string, [en: string, bn: string]> = {
  possible_water_to_land_change: ['Water became land', 'পানি থেকে মাটি'],
  possible_new_water_extent: ['Land became water', 'মাটি থেকে পানি'],
  possible_bare_or_built_fill: ['Perhaps bare ground or buildings', 'হয়তো খালি মাটি বা স্থাপনা'],
  possible_vegetation_or_sediment_blockage: ['Perhaps plants or silt', 'হয়তো গাছপালা বা পলি'],
  possible_vegetation_blockage: ['Perhaps plants in the water', 'হয়তো পানিতে গাছপালা'],
  possible_subpixel_water_fraction_decline_with_ndbi_support: ['Perhaps narrower, with more buildings', 'হয়তো সরু হয়েছে, স্থাপনা বেড়েছে'],
  possible_subpixel_fill_with_sar_structure_support: ['Less water and a new radar echo, perhaps filling', 'পানি কমেছে, রাডারে নতুন প্রতিফলন, হয়তো ভরাট'],
  possible_high_vv_structure_backscatter_change: ['Strong new radar echo', 'রাডারে নতুন জোরালো প্রতিফলন'],
  high_vv_structure_change: ['Strong new radar echo', 'রাডারে নতুন জোরালো প্রতিফলন'],
  bare_fill_or_built: ['Bare ground or buildings', 'খালি মাটি বা স্থাপনা'],
  vegetation_blockage: ['Covered by plants', 'গাছপালায় ঢাকা'],
};

const className = (value: unknown): string => {
  const known = CLASS_NAMES[textOf(value)];
  if (known) return words(...known);
  return plain(value) || words('Marked change', 'চিহ্নিত পরিবর্তন');
};

const datesOf = (check: CardContext['check']) => ({
  before: longDate(check?.before?.datetime),
  after: longDate(check?.after?.datetime || check?.after_datetime),
});

/** What the two pictures show, with their dates as far as they are known. */
function seenBetween({ before, after }: { before: string; after: string }, was: [en: string, bn: string], is: [en: string, bn: string]): string {
  return words(
    `In the ${before ? `picture of ${before}` : 'earlier picture'} this was ${was[0]}, in the ${after ? `one of ${after}` : 'later one'} it is ${is[0]}.`,
    `${before ? `${before} তারিখের` : 'আগের'} ছবিতে এখানে ${was[1]} ছিল, ${after ? `${after} তারিখের` : 'পরের'} ছবিতে ${is[1]}।`,
  );
}

const MEANING: Record<'loss' | 'gain', Record<ModuleId, [en: string, bn: string]>> = {
  loss: {
    charlife: ['On a river this is often sand or a new char.', 'নদীতে এটি প্রায়ই বালু বা নতুন চর।'],
    canalwatch: ['It may be the dry season, water plants or filling.', 'শুকনো মৌসুম, কচুরিপানা বা ভরাটের কারণে এমন হতে পারে।'],
  },
  gain: {
    charlife: ['The river may have cut into the bank or covered a sandbar.', 'নদী পাড় ভেঙে থাকতে পারে বা চর ডুবিয়ে থাকতে পারে।'],
    canalwatch: ['It may be high water or newly dug ground.', 'পানি বেড়ে থাকতে পারে বা জায়গাটি খোঁড়া হয়ে থাকতে পারে।'],
  },
};

const WATER: [string, string] = ['water', 'পানি'];
const LAND: [string, string] = ['land', 'মাটি'];

function changeCard(p: any, context: CardContext): FeatureCard {
  const cls = textOf(p.class);
  const role = liveFeatureRole({ properties: p });
  const dates = datesOf(context.check);
  const index = context.index ?? numberOf(p._cw_idx);
  const lost = cls === 'possible_water_to_land_change';
  const parent = role === 'candidate_parent';
  const radar = role === 'proxy_overlay' || /high_vv|sar_structure/.test(cls);
  const meaning = context.module && MEANING[lost ? 'loss' : 'gain'][context.module];
  const pixels = numberOf(p.source_pixel_count);

  let text: string;
  if (radar) {
    text = words(
      'The radar echo here is much stronger in the later picture. New buildings, embankments or filled ground can do that.',
      'পরের ছবিতে এখানে রাডারের প্রতিফলন অনেক জোরালো। নতুন ভবন, বাঁধ বা ভরাট মাটিতে এমন হতে পারে।',
    );
  } else if (!parent) {
    text = words(
      'Water went away here. This is what the later picture looks like at the spot.',
      'এখান থেকে পানি সরে গেছে। পরের ছবিতে জায়গাটি দেখতে এ রকম।',
    );
  } else {
    text = lost ? seenBetween(dates, WATER, LAND) : seenBetween(dates, LAND, WATER);
    if (meaning) text += ` ${words(...meaning)}`;
  }

  const actions: FeatureAction[] = [];
  if (context.check?.id) {
    actions.push({ do: 'compare' });
    if (parent && lost && index !== null && Number.isInteger(index)) actions.push({ do: 'history', analysisId: context.check.id, index });
  }
  actions.push(ZOOM);

  return {
    // a radar echo is neither water lost nor water gained: it waits for a person to look
    tone: radar ? 'place' : cls === 'possible_new_water_extent' ? 'gain' : 'loss',
    title: className(cls),
    text,
    facts: facts([
      ...areaFacts(p),
      ...(parent ? [] : ([[words('Pictures', 'ছবি'), dates.before && dates.after ? words(`${dates.before} and ${dates.after}`, `${dates.before} ও ${dates.after}`) : '']] as Fact[])),
    ]),
    caution: sentences(
      radar ? words('Not proof of construction. Please check on the ground.', 'এটি নির্মাণের প্রমাণ নয়। মাঠে গিয়ে যাচাই করুন।') : notProof(),
      pixels !== null && pixels > 0 && pixels < 5
        && words('The spot is only a few dots in the picture, so its size and shape are rough.', 'ছবিতে জায়গাটি মাত্র কয়েকটি বিন্দু, তাই মাপ ও আকার মোটামুটি।'),
    ),
    source: words('Satellite pictures, compared by HydroLens', 'স্যাটেলাইটের ছবি, তুলনা করেছে HydroLens'),
    actions,
  };
}

function changeHover(p: any, { module }: CardContext): string {
  const cls = textOf(p.class);
  const area = sizeOf(p);
  if (cls === 'possible_water_to_land_change') {
    const canal = words('perhaps dry, plants or filled', 'হয়তো শুকনো, গাছপালা বা ভরাট');
    const river = words('perhaps sand or a char', 'হয়তো বালু বা চর');
    return line(className(cls), module === 'canalwatch' ? canal : module === 'charlife' ? river : '', area);
  }
  if (cls === 'possible_new_water_extent') return line(className(cls), module === 'charlife' ? words('bank or sandbar', 'পাড় বা চর') : '', area);
  return line(className(cls), area);
}

/**
 * How sure the model is. The server reads this at one point in the middle of the shape, and sends 0 where that point lies
 * outside a bent shape. A marked shape always has at least 0.55, so a lower value says nothing.
 */
const modelIsSure = (p: any): string => {
  const sure = numberOf(p.probability ?? p.confidence);
  return sure !== null && sure >= 0.5 ? share(sure) : '';
};

function aiCard(p: any, { check }: CardContext): FeatureCard {
  const simple = /linear|bootstrap|uncalibrated/i.test(textOf(p.model_mode));
  return {
    tone: 'ai',
    title: className(p.predicted_class ?? p.class),
    text: words('An AI model reads the later picture this way.', 'একটি এআই মডেল পরের ছবি দেখে এমন মনে করছে।'),
    facts: [...facts([[words('How sure the model is', 'মডেল কতটা নিশ্চিত'), modelIsSure(p)]]), ...areaFacts(p)],
    caution: sentences(
      words('It says what the ground looks like, not why. Check on the ground before you act on it.', 'জায়গাটি দেখতে কেমন তা বলে, কারণ বলে না। কিছু করার আগে মাঠে যাচাই করুন।'),
      simple && words('This comes from the simpler model, which has not been tested against field checks.', 'এটি সরল মডেলের ফল, যা মাঠের তথ্যের সঙ্গে মিলিয়ে দেখা হয়নি।'),
    ),
    source: words('HydroLens AI model', 'HydroLens-এর এআই মডেল'),
    actions: check?.id || textOf(p.analysis_id) ? [{ do: 'compare' }, ZOOM] : [ZOOM],
  };
}

const aiHover = (p: any) => line(words('AI model', 'এআই মডেল'), className(p.predicted_class ?? p.class), modelIsSure(p));

// ---------------------------------------------------------------- ponds and wetlands that lost water

const pondTier = (p: any): string =>
  p.recheck_status === 'water_back'
    ? words('Water is back: check others first', 'আবার পানি দেখা গেছে: আগে অন্যগুলো যাচাই করুন')
    : p.tier === 'strong'
      ? words('Strong: check first', 'জোরালো: আগে যাচাই করুন')
      : p.tier === 'possible'
        ? words('Weaker: possible', 'দুর্বল: সম্ভাব্য')
        : '';

/** Radar only says what the change probably is if it is real: a dry field or bare bank also looks like filling. */
function pondCause(tag: string): string {
  if (!tag) return '';
  if (tag === 'likely_plants') {
    return words('If the change is real, it is more likely plants (such as water hyacinth) than earth filling.', 'পরিবর্তনটি সত্যি হলে, মাটি ভরাটের চেয়ে গাছপালা (যেমন কচুরিপানা) হওয়ার সম্ভাবনা বেশি।');
  }
  if (tag === 'likely_fill') {
    return words(
      'If the change is real, it is more likely earth or sand filling than plants. A dry field or bare bank can look the same, so check on the ground.',
      'পরিবর্তনটি সত্যি হলে, গাছপালার চেয়ে মাটি বা বালু ভরাট হওয়ার সম্ভাবনা বেশি। শুকনো জমি বা খালি পাড়ও একই রকম দেখায়, তাই মাঠে যাচাই করুন।',
    );
  }
  return words('It cannot tell plants from earth filling here.', 'এখানে গাছপালা নাকি মাটি ভরাট, রাডারে বোঝা যাচ্ছে না।');
}

/** Water that came back speaks against filling only: ponds choked by plants hold water too. */
function pondRecheck(p: any): string {
  const year = textOf(p.recheck_season);
  const when = year ? [`in September to November ${year}`, `${year} সালের সেপ্টেম্বর থেকে নভেম্বরে`] : ['after the monsoon', 'বর্ষার পরে'];
  switch (p.recheck_status) {
    case 'water_back':
      return words(
        `Water was seen again ${when[0]}, so filling is less likely. It could be plants or seasonal drying.`,
        `${when[1]} আবার পানি দেখা গেছে, তাই ভরাটের সম্ভাবনা কম। গাছপালা বা মৌসুমি শুকানো হতে পারে।`,
      );
    case 'still_dry':
      return words(
        `There was still little open water ${when[0]}. That fits filling, thick plants or a field.`,
        `${when[1]} খোলা পানি তখনও কম ছিল। ভরাট, ঘন গাছপালা বা জমি হতে পারে।`,
      );
    case 'mixed':
      return words(`The pictures ${when[0]} disagree on whether water came back.`, `পানি ফিরেছে কি না, ${when[1]} তোলা ছবি থেকে স্পষ্ট নয়।`);
    case 'not_enough_images':
      return words(`There were not enough clear pictures ${when[0]} to check again.`, `${when[1]} আবার যাচাইয়ের মতো যথেষ্ট পরিষ্কার ছবি ছিল না।`);
    default:
      return '';
  }
}

function pondCard(p: any, { collection, simple }: CardContext): FeatureCard {
  const before = longDate(p.before);
  const after = longDate(p.after);
  const right = p.tier ? rightInTen(collection?.meta?.tiers?.[p.tier]) : null;
  return {
    tone: 'risk',
    title: words('Pond or wetland that lost water', 'পানি হারানো পুকুর বা জলাভূমি'),
    text: words(
      `There was water most of the year before${before ? ` ${before}` : ''}, but rarely in the year after${after ? ` ${after}` : ''}.`,
      `${before ? `${before} এর ` : ''}আগের বছরে বেশির ভাগ সময় পানি ছিল, কিন্তু ${after ? `${after} এর ` : ''}পরের বছরে খুব কম।`,
    ),
    facts: facts([
      [words('How strong the sign is', 'চিহ্ন কতটা জোরালো'), pondTier(p)],
      [words('Score', 'স্কোর'), simple ? '' : withUnit(p.score_pct, ' of 100', '/১০০')],
      [words('Area', 'আয়তন'), squareMetres(p.area_m2)],
      [words('What radar suggests', 'রাডার কী বলে'), pondCause(textOf(p.cause_tag))],
      [words('Looked at again', 'আবার দেখা'), pondRecheck(p)],
    ]),
    // the share is measured on places that people looked at; without it, the range found for all marked spots
    caution: words(
      `Not proof. Of 10 places like this that people checked, about ${right ?? '4 to 5'} were really filled or choked by plants (under 2 in 10 at random places).`,
      `এটি প্রমাণ নয়। মানুষ যাচাই করেছেন এমন ১০টি জায়গার মধ্যে প্রায় ${right ?? '৪ থেকে ৫'}টি সত্যিই ভরাট বা গাছপালায় আটকানো ছিল (এলোমেলো জায়গায় ১০টির মধ্যে ২টিরও কম)।`,
    ),
    source: words('A year of Sentinel-2 and Sentinel-1 pictures before and after', 'আগের ও পরের এক বছরের Sentinel-2 ও Sentinel-1 ছবি'),
    actions: [ZOOM, REPORT],
  };
}

function pondHover(p: any): string {
  const name = words('Pond or wetland that lost water', 'পানি হারানো পুকুর বা জলাভূমি');
  const year = textOf(p.recheck_season);
  if (p.recheck_status === 'water_back') {
    return line(name, year ? words(`water seen again in ${year}`, `${year} সালে আবার পানি দেখা গেছে`) : words('water seen again', 'আবার পানি দেখা গেছে'));
  }
  return line(name, p.tier === 'strong' ? words('strong sign, check first', 'জোরালো চিহ্ন, আগে যাচাই করুন') : words('possible, to be checked', 'সম্ভাব্য, যাচাই করুন'));
}

// ---------------------------------------------------------------- rivers, canals, wetlands

const WATERWAY_KINDS: Record<string, [en: string, bn: string]> = {
  river: ['River', 'নদী'],
  canal: ['Canal (khal)', 'খাল'],
  stream: ['Stream', 'ছড়া'],
  tidal_channel: ['Tidal channel', 'জোয়ার-ভাটার খাল'],
  drain: ['Drain', 'নালা'],
  ditch: ['Ditch', 'নালা'],
};

const waterwayKind = (p: any): string => {
  const known = WATERWAY_KINDS[textOf(p.waterway).toLowerCase()];
  return known ? words(...known) : words('Waterway', 'জলধারা');
};

const mapSource = () => words('© OpenStreetMap contributors', '© OpenStreetMap-এর অবদানকারীরা');

function waterwayCard(p: any): FeatureCard {
  const name = inPageLanguage(p.name_en || p.name, p.name);
  const covered = textOf(p.tunnel) && textOf(p.tunnel) !== 'no';
  return {
    tone: 'water',
    title: name || waterwayKind(p),
    facts: facts([
      [words('Kind', 'ধরন'), name ? waterwayKind(p) : ''],
      [words('Width on the map', 'মানচিত্রে প্রস্থ'), metres(p.width, 1)],
      [words('Here', 'এখানে'), covered ? words('runs through a pipe or culvert', 'পাইপ বা কালভার্টের ভেতর দিয়ে যায়') : ''],
    ]),
    caution: words('Drawn by volunteers. The line can be out of date and is not a legal boundary.', 'স্বেচ্ছাসেবকদের আঁকা। রেখাটি পুরোনো হতে পারে, আর এটি আইনি সীমানা নয়।'),
    source: mapSource(),
    actions: [ZOOM],
  };
}

const WETLAND_KINDS: Record<string, [en: string, bn: string]> = {
  marsh: ['Marsh', 'জলাভূমি, ঘাস ও নলে ভরা'],
  swamp: ['Swamp with trees', 'গাছপালায় ভরা জলাভূমি'],
  wet_meadow: ['Wet meadow', 'ভেজা ঘাসের জমি'],
  reedbed: ['Reeds', 'নলখাগড়ার বন'],
  mangrove: ['Mangrove', 'ম্যানগ্রোভ বন'],
  tidalflat: ['Tidal flat', 'জোয়ার-ভাটার চর'],
};

const mappedWetland = () => words('Mapped wetland', 'মানচিত্রে আঁকা জলাভূমি');

function wetlandCard(p: any): FeatureCard {
  const kind = WETLAND_KINDS[textOf(p.wetland).toLowerCase()];
  const areaLabel = p.clipped_to_pilot_aoi ? words('Size inside the watched area', 'পর্যবেক্ষণ এলাকার ভেতরে আয়তন') : words('Size', 'আয়তন');
  return {
    tone: 'wetland',
    title: inPageLanguage(p.name_en || p.name, p.name) || mappedWetland(),
    facts: facts([
      [words('Kind', 'ধরন'), kind ? words(...kind) : ''],
      [areaLabel, withUnit(p.area_km2, ' km²', ' বর্গকিলোমিটার', 2)],
    ]),
    caution: words('Drawn by volunteers, for reference only. Not an official or legal boundary.', 'স্বেচ্ছাসেবকদের আঁকা, শুধু ধারণার জন্য। সরকারি বা আইনি সীমানা নয়।'),
    source: mapSource(),
    link: webLink(p.reference_url, words('See it on OpenStreetMap', 'OpenStreetMap-এ দেখুন')),
    actions: [ZOOM],
  };
}

// ---------------------------------------------------------------- river banks: measured, forecast, official

const reachName = (p: any) => inPageLanguage(p.reach, p.reach_bn);
const riverPart = () => words('River stretch', 'নদী-অংশ');
/** The source file writes NODATA where a river has no name; textOf() treats that as missing. */
const riverName = (p: any) => (textOf(p.river) ? inPageLanguage(p.river, p.river_bn) : riverPart());

function pastErosionCard(p: any): FeatureCard {
  const id = textOf(p.reach_id);
  return {
    tone: 'risk',
    title: riverName(p),
    text: words('How much bank was lost and how much new land appeared in an average year from 2000 to 2019, measured in Landsat pictures.', '২০০০ থেকে ২০১৯ সালে বছরে গড়ে কতটা পাড় ভেঙেছে ও কতটা জমি জেগেছে, ল্যান্ডস্যাটের ছবিতে মাপা।'),
    facts: facts([
      [words('Bank lost', 'পাড় ভেঙেছে'), metresAYear(p.erosion_m_per_yr)],
      [words('New land', 'চর বা জমি জেগেছে'), metresAYear(p.accretion_m_per_yr)],
      [words('River width', 'নদীর প্রস্থ'), metres(p.width_m)],
      [words('Stretch number', 'নদী-অংশের নম্বর'), id],
    ]),
    caution: words('An average of past years for a first look, not a forecast.', 'আগের বছরগুলোর গড়, শুধু প্রাথমিক ধারণার জন্য। এটি পূর্বাভাস নয়।'),
    source: textOf(p.source) || 'REAL, Langhorst & Pavelsky 2022, CC BY 4.0',
    actions: [ZOOM],
  };
}

const pastErosionHover = (p: any) => {
  const rate = numberOf(p.erosion_m_per_yr);
  return line(riverName(p), rate === null ? '' : words(`lost ${rate.toFixed(1)} m of bank a year, 2000–2019`, `বছরে ${rate.toFixed(1)} মিটার পাড় ভেঙেছে, ২০০০–২০১৯`));
};

/** "20 to 40%", or "60% or more" for the open-ended class. */
function chanceRange(p: any): string {
  const [low, high] = [numberOf(p.prob_low), numberOf(p.prob_high)];
  if (low === null) return '';
  const from = Math.round(low * 100);
  return high === null || high >= 1 ? words(`${from}% or more`, `${from}% বা বেশি`) : words(`${from} to ${Math.round(high * 100)}%`, `${from} থেকে ${Math.round(high * 100)}%`);
}

function erosionChanceCard(p: any, { collection }: CardContext): FeatureCard {
  const year = textOf(p.forecast_year);
  const test = erosionChanceTest(collection?.metadata);
  return {
    tone: 'risk',
    title: reachName(p) || riverPart(),
    text: year
      ? words(`How likely it is that this land is river after the ${year} monsoon.`, `${year} সালের বর্ষার পরে এই জমি নদী হয়ে যাওয়ার সম্ভাবনা কতটা।`)
      : words('How likely it is that this land is river after the next monsoon.', 'আগামী বর্ষার পরে এই জমি নদী হয়ে যাওয়ার সম্ভাবনা কতটা।'),
    facts: facts([
      [words('Chance', 'সম্ভাবনা'), chanceRange(p)],
      [words('Worked out from water maps of', 'যে বছরগুলোর পানির মানচিত্র থেকে'), yearsOf(p.based_on_years)],
    ]),
    caution: words(
      `An AI forecast for a first look, not the exact bank line. Tested with one place that eroded and one that did not, it picked the right one about ${test.modelPairs} times in 10 (AUC ${test.model}); simple methods about ${test.simplePairs} times (${test.simple}).`,
      `প্রাথমিক ধারণার জন্য এআই পূর্বাভাস, পাড়ের নির্দিষ্ট রেখা নয়। পরীক্ষায়, একটি ভাঙা ও একটি না-ভাঙা জায়গার মধ্যে ১০ বারে প্রায় ${test.modelPairs} বার ঠিকটি চিনেছে (এইউসি ${test.model}); সরল পদ্ধতিতে প্রায় ${test.simplePairs} বার (${test.simple})।`,
    ),
    source: words('HydroLens AI forecast (U-Net) from satellite water maps', 'স্যাটেলাইটের পানির মানচিত্র থেকে HydroLens-এর এআই পূর্বাভাস (ইউ-নেট)'),
    actions: [ZOOM],
  };
}

const yearsOf = (value: unknown) => {
  const years = textOf(value).replace('-', '–');
  return years && words(years, years);
};

function erosionChanceHover(p: any): string {
  const year = textOf(p.forecast_year);
  const range = chanceRange(p);
  return line(
    reachName(p) || riverPart(),
    range && (year ? words(`${range} chance of erosion by ${year}`, `${year} সালের মধ্যে ভাঙনের সম্ভাবনা ${range}`) : words(`${range} chance of erosion by next year`, `আগামী বছরের মধ্যে ভাঙনের সম্ভাবনা ${range}`)),
  );
}

const LEVEL_NAMES: Record<string, [en: string, bn: string]> = {
  low: ['Low', 'কম'],
  moderate: ['Moderate', 'মাঝারি'],
  high: ['High', 'বেশি'],
  very_high: ['Very high', 'খুব বেশি'],
};

const BANK_SIDES: Record<string, [en: string, bn: string]> = {
  east: ['east bank', 'পূর্ব পাড়'],
  west: ['west bank', 'পশ্চিম পাড়'],
  north: ['north bank', 'উত্তর পাড়'],
  south: ['south bank', 'দক্ষিণ পাড়'],
  left: ['left bank', 'বাম পাড়'],
  right: ['right bank', 'ডান পাড়'],
};

const charEdge = () => words('edge of a char', 'চরের কিনারা');
const riverBank = () => words('River bank', 'নদীর পাড়');

/** Why this bank stands out from a typical one. Null: the server did not say. */
export function bankRiskReasons(p: any): string[] | null {
  if (!Array.isArray(p?.risk_reasons) || numberOf(p.p_retreat_gt50m_pct) === null) return null;
  const move = metres(p.mean_yearly_move_m);
  const span = metres(p.recent_span_m);
  const model = share(p.unet_strip_probability);
  const known: Record<string, () => string> = {
    unet: () =>
      words(`The AI model gives the land behind this bank a higher chance than usual of becoming river${model && ` (${model})`}.`, `এআই মডেলের হিসাবে এই পাড়ের পেছনের জমি নদী হয়ে যাওয়ার সম্ভাবনা বেশি${model && ` (${model})`}।`),
    mean_move: () => words(`This bank moves a lot${move && `, about ${move} a year on average`}.`, `এই পাড় প্রতি বছর অনেক সরে${move && `, গড়ে বছরে প্রায় ${move}`}।`),
    span: () => (span ? words(`It moved ${span} over the last 4 years, so it is still active.`, `গত ৪ বছরে ${span} সরেছে, তাই এখনো সক্রিয়।`) : ''),
    char: () => words('It is the edge of a char, and those shift more than mainland banks.', 'এটি চরের কিনারা, যা মূল পাড়ের চেয়ে বেশি সরে।'),
    braided: () => words('The river has several channels here.', 'এখানে নদীর একাধিক ধারা আছে।'),
  };
  return p.risk_reasons.map((reason: any) => known[reason?.key]?.() || '').filter(Boolean);
}

function bankRiskCard(p: any, { collection, simple }: CardContext): FeatureCard {
  const isChar = p.kind === 'char';
  const pct = numberOf(p.p_retreat_gt50m_pct);
  const chance = percent(p.p_retreat_gt50m_pct, 1);
  const side = BANK_SIDES[textOf(p.bank).toLowerCase()];
  const level = LEVEL_NAMES[textOf(p.level)];
  const span = metres(p.recent_span_m);
  const protection = metres(p.osm_protection_m);
  const model = numberOf(p.unet_strip_probability);
  const year = textOf(p.last_year);
  const reasons = bankRiskReasons(p);
  const modelIsReason = reasons !== null && p.risk_reasons.some((reason: any) => reason?.key === 'unet');
  const test = bankRiskTest(collection?.metadata);
  // built without a map of buildings the layer has 0 on every single bank: then nobody has counted
  const all: any[] | undefined = collection?.features;
  const nobodyCounted = Boolean(all?.length) && all!.every((f) => !(Number(f?.properties?.buildings_in_band) > 0));
  const people = nobodyCounted ? [] : [
    counted(p.buildings_in_band, 'building', 'buildings', 'টি ভবন'),
    numberOf(p.people_high) !== null ? words(peopleRange(p.people_low, p.people_high), peopleRange(p.people_low, p.people_high, 'bn')) : numberOf(p.residents_in_band) === null ? '' : words(`about ${counted(p.residents_in_band, 'person', 'people', '')}`, `প্রায় ${digits(numberOf(p.residents_in_band)!)} জন মানুষ`),
    counted(p.schools_in_band, 'school', 'schools', 'টি স্কুল'),
  ].filter(Boolean);
  return {
    tone: 'risk',
    title: line(reachName(p) || riverBank(), isChar ? charEdge() : side ? words(...side) : ''),
    text: sentences(
      chance && words(`The chance that this bank moves back more than 50 m by next year is ${chance}.`, `আগামী বছরের মধ্যে এই পাড় ৫০ মিটারের বেশি ভাঙার সম্ভাবনা ${chance}।`),
      pct !== null
        && words(`Of banks like this, ${inTen(pct)} lose that much in a year: ${lengthLike(50)}.`, `এমন ${inTen(pct, 'bn')} পাড়ে এক বছরে এতটা ভাঙে: ${lengthLike(50, 'bn')}।`),
      p.stopped === true && span
        && words(
          `It has stayed within ${span} for 4 years (protected or stable), so its old movement counts for less.`,
          `পাড়টি ৪ বছর ধরে ${span}ের মধ্যে আছে (সুরক্ষিত বা স্থির), তাই আগের সরে যাওয়া কম ধরা হয়েছে।`,
        ),
    ),
    facts: facts([
      [words('Priority for a visit', 'দেখতে যাওয়ার অগ্রাধিকার'), level ? words(...level) : ''],
      [
        words('Why it is marked', 'কেন চিহ্নিত'),
        reasons === null ? '' : reasons.join(' ') || words('No single reason stands out above a typical bank.', 'কোনো একটি কারণ সাধারণ পাড়ের চেয়ে বেশি নয়।'),
      ],
      [words('On the strip behind this bank', 'এই পাড়ের পেছনের অংশে'), people.join(', ')],
      [words('Most bank lost in the last 3 years', 'গত ৩ বছরে সবচেয়ে বেশি ভাঙন'), metres(p.max_3yr_retreat_m)],
      [words('Protection works nearby', 'কাছের সুরক্ষা কাজ'), protection && words(`${protection} away, drawn on OpenStreetMap`, `${protection} দূরে, OpenStreetMap-এ আঁকা`)],
      [words('River here', 'এখানকার নদী'), p.braided === true ? words('several channels, so a wider strip was looked at', 'একাধিক ধারা, তাই বেশি চওড়া অংশ দেখা হয়েছে') : ''],
      // already among the reasons, or 0: the layer writes 0 when the model has no value for the bank
      [words('AI model (U-Net) alone', 'শুধু এআই মডেল (ইউ-নেট)'), model && !modelIsReason && !simple ? share(model) : ''],
      [words('Last picture', 'শেষ ছবি'), year && words(year, year)],
    ]),
    caution: sentences(people.length > 0 && words('The numbers of people and buildings are estimates, counted from older satellite pictures; some buildings may be gone.', 'মানুষ ও ভবনের সংখ্যা আনুমানিক, পুরোনো স্যাটেলাইট ছবি থেকে গোনা; কিছু ভবন এখন নাও থাকতে পারে।'),
      p.river === 'teesta'
        ? words(
            `A forecast for a first look: please check on the ground. On the Teesta it is weak: between a bank that moved and one that did not, it picked the right one about ${test.teestaPairs} times in 10 (AUC ${test.teesta}).`,
            `প্রাথমিক ধারণার জন্য পূর্বাভাস, মাঠে যাচাই করুন। তিস্তায় এটি দুর্বল: একটি ভাঙা ও একটি না-ভাঙা পাড়ের মধ্যে ১০ বারে প্রায় ${test.teestaPairs} বার ঠিকটি চিনেছে (এইউসি ${test.teesta})।`,
          )
        : words(
            `A forecast for a first look: please check on the ground. Tested with a bank that moved and one that did not, it picked the right one about ${test.bankPairs} times in 10 (AUC ${test.bank}).`,
            `প্রাথমিক ধারণার জন্য পূর্বাভাস, মাঠে যাচাই করুন। পরীক্ষায়, একটি ভাঙা ও একটি না-ভাঙা পাড়ের মধ্যে ১০ বারে প্রায় ${test.bankPairs} বার ঠিকটি চিনেছে (এইউসি ${test.bank})।`,
          )),
    source: words('HydroLens forecast from satellite water maps', 'স্যাটেলাইটের পানির মানচিত্র থেকে HydroLens-এর পূর্বাভাস'),
    actions: [ZOOM, REPORT],
  };
}

function bankRiskHover(p: any): string {
  const chance = percent(p.p_retreat_gt50m_pct, 1);
  return line(
    reachName(p) || riverBank(),
    p.kind === 'char' ? charEdge() : '',
    chance
      ? words(`${chance} chance of losing more than 50 m by next year`, `আগামী বছরের মধ্যে ৫০ মিটারের বেশি ভাঙার সম্ভাবনা ${chance}`)
      : words('no score', 'হিসাব করা যায়নি'),
  );
}

function canalFillCard(p: any): FeatureCard {
  const model = textOf(p.model_active);
  return {
    tone: 'risk',
    title: words('Canal that may hold less water in 12 months', '১২ মাসে পানি কমতে পারে এমন খাল'),
    facts: facts([
      [words('Chance of less water', 'পানি কমার সম্ভাবনা'), percent(p.mean_loss_prob_pct, 1)],
      [words('Of this, drier or bare', 'এর মধ্যে শুকনো বা খালি'), percent(p.mean_fill_prob_pct, 1)],
      [words('Of this, more plants', 'এর মধ্যে গাছপালা বাড়া'), percent(p.mean_choke_prob_pct, 1)],
      [words('Area', 'আয়তন'), squareMetres(p.area_m2)],
    ]),
    caution: words(
      'It predicts that satellites see less water, not that the canal is being filled. In hand checks it found real filling no better than a guess.',
      'এটি স্যাটেলাইটে পানি কম দেখা যাওয়ার পূর্বাভাস, ভরাটের নয়। হাতে যাচাইয়ে আসল ভরাট চিনতে এটি অনুমানের চেয়ে ভালো করেনি।',
    ),
    source: sentences(words('HydroLens AI forecast, experimental', 'HydroLens-এর এআই পূর্বাভাস, পরীক্ষামূলক'), model && words(`(model ${model})`, `(মডেল ${model})`)),
    actions: [ZOOM, REPORT],
  };
}

function canalFillHover(p: any): string {
  const chance = percent(p.mean_loss_prob_pct, 1);
  const cause =
    p.dominant_threat === 'vegetation_choking' ? words('more plants', 'গাছপালা বাড়ছে') : p.dominant_threat ? words('drier or bare', 'শুকনো বা খালি') : '';
  return line(chance ? words(`${chance} chance of less water in 12 months`, `১২ মাসে পানি কমার সম্ভাবনা ${chance}`) : words('May hold less water in 12 months', '১২ মাসে পানি কমতে পারে'), cause);
}

function oldForecastCard(p: any): FeatureCard {
  return {
    tone: 'risk',
    title: words('Severe erosion was predicted here', 'এখানে তীব্র ভাঙনের পূর্বাভাস ছিল'),
    text: words(
      'CEGIS expected severe erosion here, in a forecast of 2018/2019 for the Water Development Board (BWDB).',
      'সিইজিআইএস এখানে তীব্র ভাঙনের পূর্বাভাস দিয়েছিল, পানি উন্নয়ন বোর্ডের (পাউবো) জন্য ২০১৮/২০১৯ সালে।',
    ),
    facts: facts([[words('Name in the source', 'উৎসে নাম'), plain(p.label)]]),
    caution: words('An old forecast, kept for reference only.', 'পুরোনো পূর্বাভাস, শুধু তথ্যের জন্য রাখা।'),
    source: textOf(p.source) || words('CEGIS for BWDB, via Freihardt & Frey 2023 (CC BY 4.0)', 'পাউবোর জন্য সিইজিআইএস, Freihardt & Frey 2023 থেকে (CC BY 4.0)'),
    actions: [ZOOM],
  };
}

function officialForecastCard(p: any): FeatureCard {
  const strips = numberOf(p.hydrolens_strips);
  const risky = numberOf(p.hydrolens_high_or_very_high);
  const own =
    strips === null
      ? ''
      : strips === 0
        ? words('HydroLens does not cover this stretch yet', 'HydroLens এখনো এই অংশ দেখে না')
        : risky === null
          ? ''
          : words(`${risky} of its ${strips} bank stretches here have a high or very high risk`, `এখানে ${strips}টি পাড়-অংশের মধ্যে ${risky}টির ঝুঁকি বেশি বা খুব বেশি`);
  return {
    tone: 'risk',
    title: line(inPageLanguage(p.upazila, p.upazila_bn), inPageLanguage(p.river, p.river_bn)) || words('CEGIS forecast 2026', 'সিইজিআইএস পূর্বাভাস ২০২৬'),
    text: words('CEGIS expects riverbank erosion in this upazila in 2026.', 'সিইজিআইএস-এর হিসাবে ২০২৬ সালে এই উপজেলায় নদীভাঙন হতে পারে।'),
    facts: facts([
      [words('District', 'জেলা'), inPageLanguage(p.district, p.district_bn)],
      [words('What HydroLens finds', 'HydroLens কী বলে'), own],
    ]),
    caution: words('Only the upazila was published. The exact bank and village are not known.', 'শুধু উপজেলার নাম প্রকাশিত হয়েছে। নির্দিষ্ট পাড় বা গ্রাম জানা নেই।'),
    source: words('CEGIS, as reported by bdnews24, 7 October 2026', 'সিইজিআইএস, বিডিনিউজ২৪-এর খবর, ৭ অক্টোবর ২০২৬'),
    link: webLink(p.source_url, words('Read the report on bdnews24', 'বিডিনিউজ২৪-এর খবরটি পড়ুন')),
    actions: [ZOOM],
  };
}

const officialForecastHover = (p: any) =>
  line(words('CEGIS forecast 2026', 'সিইজিআইএস পূর্বাভাস ২০২৬'), inPageLanguage(p.upazila, p.upazila_bn), inPageLanguage(p.river, p.river_bn));

// ---------------------------------------------------------------- borders, zones, places

const adminLevel = (p: any) =>
  p.canalwatch_boundary_level === 'ADM4' || p.shapeType === 'ADM4' ? words('Union', 'ইউনিয়ন') : words('Upazila', 'উপজেলা');

function adminCard(p: any, { collection, nameBn }: CardContext): FeatureCard {
  // the borders of upazilas and of unions come from different years
  const level = p.canalwatch_boundary_level === 'ADM4' ? 'ADM4' : 'ADM3';
  const own = collection?.sources?.[level];
  const year = textOf(own ? own.boundary_year_represented : collection?.boundary_year_represented);
  return {
    tone: 'zone',
    mark: markOf('admin-boundaries', p),
    title: inPageLanguage(p.shapeName, nameBn) || adminLevel(p),
    facts: facts([
      [words('Kind', 'ধরন'), textOf(p.shapeName) ? adminLevel(p) : ''],
      [words('Border as it was in', 'যে বছরের সীমানা'), year && words(year, year)],
    ]),
    caution: words('A simplified border for reference, not a legal land boundary.', 'ধারণার জন্য সরল করে আঁকা সীমানা, আইনি জমির সীমানা নয়।'),
    source: 'geoBoundaries, BBS / OCHA (CC BY 3.0 IGO)',
    actions: [ZOOM],
  };
}

const adminHover = (p: any, { nameBn }: CardContext) => line(inPageLanguage(p.shapeName, nameBn), adminLevel(p));

const zoneName = (p: any) => inPageLanguage(p.label) || words('Local watch zone', 'স্থানীয় নজরদারি এলাকা');

function zoneCard(p: any): FeatureCard {
  return {
    tone: 'zone',
    title: zoneName(p),
    facts: facts([
      [words('Code', 'কোড'), textOf(p.zone_code)],
      [words('Landmark', 'চেনার জায়গা'), inPageLanguage(p.landmark)],
      [words('Date of the source', 'উৎসের তারিখ'), longDate(textOf(p.source_date))],
    ]),
    caution: words('Drawn by an official and not verified. It is not a land or legal boundary.', 'একজন কর্মকর্তার আঁকা, যাচাই করা হয়নি। এটি জমির বা আইনি সীমানা নয়।'),
    source: [textOf(p.source_name), textOf(p.source_license)].filter(Boolean).join(', ') || undefined,
    link: webLink(p.source_url, words('Open the source', 'উৎস খুলুন')),
    actions: [ZOOM],
  };
}

const placeName = (r: any) => inPageLanguage(r.label_en || r.label, r.label_bn);

function placeCard(r: Partial<RegionItem>): FeatureCard {
  const caution = inPageLanguage(r.caution, r.caution_bn);
  return {
    tone: 'place',
    title: placeName(r) || words('Watched place', 'পর্যবেক্ষণের এলাকা'),
    facts: facts([
      [words('Upazila', 'উপজেলা'), inPageLanguage(r.upazila, r.upazila_bn)],
      [words('District', 'জেলা'), inPageLanguage(r.district, r.district_bn)],
      [
        words('Watched for', 'কী দেখা হয়'),
        r.module === 'charlife'
          ? words('River banks and chars', 'নদীতীর ও চর')
          : r.module === 'canalwatch'
            ? words('Canals, ponds and wetlands', 'খাল, পুকুর ও জলাভূমি')
            : '',
      ],
    ]),
    caution: sentences(caution, words('The watched area is approximate, not a legal boundary.', 'পর্যবেক্ষণের এলাকা আনুমানিক, আইনি সীমানা নয়।')),
    actions: r.id ? [{ do: 'open-place', regionId: r.id }] : [],
  };
}

/** The square around a spot that was chosen with Scan Anywhere (what the server knows about it). */
function scanBoxCard(target: any): FeatureCard {
  const reach = withUnit(target.radius_km, ' km', ' কিলোমিটার', 1);
  const [lat, lon] = [numberOf(target.lat), numberOf(target.lon)];
  const waters = (Array.isArray(target.waterways) ? target.waterways : [])
    .map((w: any) => inPageLanguage(w?.name, w?.name_bn))
    .filter(Boolean)
    .slice(0, 3);
  // without its building database the server sends zeros that mean "not counted"
  const counts = target.exposure?.available === true ? target.exposure : {};
  return {
    tone: 'zone',
    title: inPageLanguage(target.suggested_label, target.suggested_label_bn) || words('Area chosen for a check', 'পর্যবেক্ষণের জন্য বাছা এলাকা'),
    facts: facts([
      [words('Upazila', 'উপজেলা'), inPageLanguage(target.upazila, target.upazila_bn)],
      [words('Water nearby', 'কাছের নদী বা খাল'), waters.join(', ')],
      [words('Reach from the middle', 'মাঝখান থেকে দূরত্ব'), reach],
      [words('Middle', 'মাঝখান'), lat === null || lon === null ? '' : words(`${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`, `${lat.toFixed(4)}° উত্তর, ${lon.toFixed(4)}° পূর্ব`)],
      [words('Buildings on OpenStreetMap', 'OpenStreetMap-এ ভবন'), withUnit(counts.buildings, '', 'টি')],
      [words('People, estimated', 'মানুষ, আনুমানিক'), withUnit(counts.estimated_residents, '', ' জন')],
    ]),
    caution: words('Nothing has been compared here yet. The box is approximate, not a legal boundary.', 'এখানে এখনো কিছু তুলনা করা হয়নি। ঘরটি আনুমানিক, আইনি সীমানা নয়।'),
    actions: [ZOOM],
  };
}

// ---------------------------------------------------------------- reports from the ground

/** The kinds of the report form and of imported field records. The kind is what the sender saw, not a finding. */
const REPORT_KINDS: Record<string, [en: string, bn: string]> = {
  bank_erosion: ['The bank is breaking', 'নদী ভাঙছে'],
  bare_fill: ['Soil or sand is being dumped', 'মাটি বা বালু ফেলা হচ্ছে'],
  built_surface: ['A wall or building', 'দেয়াল বা ঘর'],
  vegetation_covered_waterway: ['Weeds, or the water is blocked', 'কচুরিপানা, বা পানি আটকে আছে'],
  flood_condition: ['Water is rising, or a flood', 'পানি বাড়ছে, বা বন্যা'],
  open_water: ['Water looks normal', 'পানি স্বাভাবিক'],
  seasonal_waterway: ['Water only part of the year', 'বছরের কিছু সময় পানি থাকে'],
  unchanged_reference: ['Nothing has changed', 'কিছু বদলায়নি'],
};

const REPORT_STATES: Record<string, [en: string, bn: string]> = {
  pending_review: ['Waiting for an official', 'কর্মকর্তা এখনো দেখেননি'],
  field_verified: ['Checked by an official', 'কর্মকর্তা যাচাই করেছেন'],
  not_verified: ['An official could not confirm it', 'কর্মকর্তা নিশ্চিত করতে পারেননি'],
  duplicate: ['Already reported by someone else', 'আগেই কেউ জানিয়েছেন'],
};

const fromList = (names: Record<string, [string, string]>, value: unknown): string => {
  const known = names[textOf(value)];
  return known ? words(...known) : plain(value);
};

const reportKind = (o: any) => fromList(REPORT_KINDS, o.category) || words('Field report', 'মাঠের রিপোর্ট');

function reportCard(o: Partial<ObservationItem>): FeatureCard {
  const seen = longDate(o.observed_at);
  const sent = longDate(o.created_at);
  const checked = o.status === 'field_verified';
  const accuracy = metres(o.accuracy_m);
  const hasPhoto = Boolean(o.photo_path && o.id);
  return {
    tone: 'report',
    title: reportKind(o),
    // the sender's own words, as they were written
    text: textOf(o.note) || (checked || o.note != null ? undefined : words('The note and photo are shown after an official has checked the report.', 'কর্মকর্তা যাচাই করার পরে লেখা ও ছবি দেখানো হয়।')),
    facts: facts([
      [words('State', 'অবস্থা'), fromList(REPORT_STATES, o.status)],
      [words('Seen on', 'দেখার তারিখ'), seen],
      [words('Sent on', 'পাঠানোর তারিখ'), sent !== seen ? sent : ''],
      [words('Sent by', 'পাঠিয়েছেন'), inPageLanguage(o.reporter)],
      [words('Watch zone', 'নজরদারি এলাকা'), inPageLanguage(o.microzone_label || o.microzone_code)],
      [words('Position correct to about', 'অবস্থানের ভুল প্রায়'), accuracy],
    ]),
    caution: checked ? undefined : words('What one person reported. It has not been confirmed.', 'একজনের পাঠানো খবর। এটি নিশ্চিত করা হয়নি।'),
    source: words('Sent in through HydroLens', 'HydroLens-এর মাধ্যমে পাঠানো'),
    photo: hasPhoto
      ? { url: `/api/v1/observations/${encodeURIComponent(o.id!)}/photo`, alt: words(`Photo from the field: ${reportKind(o)}`, `মাঠের ছবি: ${reportKind(o)}`) }
      : undefined,
    actions: [ZOOM],
  };
}

const reportHover = (o: any) =>
  line(words('Field report', 'মাঠের রিপোর্ট'), reportKind(o), fromList(REPORT_STATES, o.status), o.photo_path ? words('with photo', 'ছবিসহ') : '');

// ---------------------------------------------------------------- by kind

interface Speaker {
  card: (properties: any, context: CardContext) => FeatureCard;
  hover: (properties: any, context: CardContext) => string;
}

const titleOf = (card: Speaker['card']): Speaker['hover'] => (p, context) => card(p, context).title;

const change: Speaker = { card: changeCard, hover: changeHover };
const waterway: Speaker = { card: waterwayCard, hover: titleOf(waterwayCard) };

const SPEAKERS: Partial<Record<FeatureKind, Speaker>> = {
  'water-loss': change,
  'new-water': change,
  detail: change,
  'high-vv': change,
  'ml-prob': { card: aiCard, hover: aiHover },
  'pond-loss': { card: pondCard, hover: pondHover },
  waterway,
  'osm-waterways': waterway,
  flow: waterway,
  'osm-wetlands': { card: wetlandCard, hover: titleOf(wetlandCard) },
  'real-erosion': { card: pastErosionCard, hover: pastErosionHover },
  'erosion-probability': { card: erosionChanceCard, hover: erosionChanceHover },
  'bank-risk': { card: bankRiskCard, hover: bankRiskHover },
  'canal-fill-risk': { card: canalFillCard, hover: canalFillHover },
  'cegis-hotspots': { card: oldForecastCard, hover: (p) => line(words('CEGIS forecast 2018/2019', 'সিইজিআইএস পূর্বাভাস ২০১৮/২০১৯'), plain(p.label)) },
  'cegis-2026': { card: officialForecastCard, hover: officialForecastHover },
  'admin-boundaries': { card: adminCard, hover: adminHover },
  microzones: { card: zoneCard, hover: (p) => line(textOf(p.zone_code), zoneName(p)) },
  places: { card: placeCard, hover: titleOf(placeCard) },
  'field-reports': { card: reportCard, hover: reportHover },
  'scan-box': { card: scanBoxCard, hover: titleOf(scanBoxCard) },
};

/**
 * The card of a pressed thing; null for layers that cannot be pressed (the frame of the watched area).
 * `properties` are the shape's own; for places, reports and the scan box the server's record itself.
 */
export function cardFor(kind: FeatureKind, properties: any, context: CardContext = {}): FeatureCard | null {
  const card = SPEAKERS[kind]?.card(properties || {}, context) ?? null;
  // "AUC 0.83" tells an expert how good a model is, and nobody else
  if (card?.caution && context.simple) card.caution = card.caution.replace(/ \((AUC |এইউসি )?[\d.০-৯]+\)/g, '');
  // a forecast is drawn by its level: the card shows the level's own mark
  return card?.tone === 'risk' ? { ...card, mark: markOf(kind as LayerKey, properties) } : card;
}

/** One line for the pointer. Empty for layers that cannot be pressed. */
export function hoverText(kind: FeatureKind, properties: any, context: CardContext = {}): string {
  return SPEAKERS[kind]?.hover(properties || {}, context) ?? '';
}
