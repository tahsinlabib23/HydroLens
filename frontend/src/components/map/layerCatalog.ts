import { bnNumbers, say } from '../../i18n/localise.ts';
import { longDate } from '../../utils/format.ts';
import type { LayerKey, ModuleId } from '../../types/canalwatch';
import type { LayerInfo, LegendRow } from './mapTypes';

/**
 * What each map layer is called, how it is drawn and how far it can be trusted.
 *
 * The map asks markOf() for the colour and mark of a shape, and the legend rows below are built with the same markOf(),
 * so the two cannot drift apart. The marks mean:
 *   hatch    thin lines rising to the right over a light wash, with an outline
 *   waves    short wave strokes over a light wash, with an outline
 *   stripes  broad bands falling to the right, without an outline
 *   fill     an even wash with a thin outline          outline, dashed   the edge alone
 *   line     a solid line                              dot               on a river line: a chain of round dots
 *   ring     a thin outline with a second one around it, so that a pond stays visible when it is small
 *   pin      a drop-shaped pin: filled when an official has checked the report, hollow before that
 */
export interface MapMark {
  colour: string;
  mark: LegendRow['mark'];
  /** On layers with levels: 0 low, 1 moderate, 2 high, 3 very high. Higher levels are drawn wider or stronger. */
  step?: number;
}

/** Chosen for the dark satellite picture. Red and blue stand for a change that was seen, and for nothing else. */
export const MAP_COLOURS = {
  loss: '#ff5a4e', // water became land
  gain: '#38b6ff', // land became water
  bare: '#e6cf9f', // bare ground or buildings where water was
  plants: '#a9d56c', // plants or silt where water was
  radar: '#cfd9e6',
  ai: '#d9c8ff',
  water: '#8fe9ea',
  wetland: '#5fc9a6',
  flow: '#53d5dc',
  place: '#f5a623',
  report: '#f0d9a8',
  zone: '#ffc563',
  frame: '#f4f8f7', // corners of the watched area
  border: 'rgba(255, 255, 255, 0.45)',
  riverSeen: '#1d8f9c', // the river as the later picture of the open check shows it
  notCompared: 'rgba(255, 255, 255, 0.4)',
  noLevel: '#b7c8c6', // a stretch without a score
} as const;

/** Forecasts and yearly rates, from low to very high: one family of its own, never the red or blue of a seen change. */
export const LEVEL_COLOURS = ['#ffd27a', '#ff9d4d', '#f0607a', '#c04bd0'] as const;

const LEVELS: Record<string, number> = { low: 0, moderate: 1, high: 2, very_high: 3, 'very high': 3 };

const atLevel = (step: number | undefined, mark: MapMark['mark']): MapMark =>
  step === undefined ? { colour: MAP_COLOURS.noLevel, mark } : { colour: LEVEL_COLOURS[step], mark, step };

/** Yearly bank erosion in metres: under 5, 5 to 15, 15 to 30, 30 or more (canalwatchai/real_erosion.py, CLASSES). */
const rateStep = (rate: unknown): number | undefined => {
  if (rate === null || rate === undefined || rate === '' || !Number.isFinite(Number(rate))) return undefined;
  return Number(rate) >= 30 ? 3 : Number(rate) >= 15 ? 2 : Number(rate) >= 5 ? 1 : 0;
};

/** Colour and mark of one shape, from the properties the server sends with it. */
export function markOf(layer: LayerKey, properties?: any): MapMark {
  const p = properties || {};
  switch (layer) {
    case 'water-loss':
      return { colour: MAP_COLOURS.loss, mark: 'hatch' };
    case 'new-water':
      return { colour: MAP_COLOURS.gain, mark: 'waves' };
    case 'detail':
      if (/vegetation/.test(p.class)) return { colour: MAP_COLOURS.plants, mark: 'fill' };
      return { colour: MAP_COLOURS.bare, mark: /subpixel/.test(p.class) ? 'outline' : 'fill' };
    case 'high-vv':
      return { colour: MAP_COLOURS.radar, mark: /subpixel/.test(p.class) ? 'outline' : 'fill' };
    case 'ml-prob':
      return { colour: MAP_COLOURS.ai, mark: 'dashed' };
    case 'pond-loss': {
      const { colour, step } = atLevel(p.tier === 'strong' ? 3 : 1, 'ring');
      // water was seen again: still there to press, but it should not compete with the open cases
      return p.recheck_status === 'water_back' ? { colour: `${colour}80`, mark: 'dashed', step } : { colour, mark: 'ring', step };
    }
    case 'osm-waterways':
      return { colour: MAP_COLOURS.water, mark: 'line' };
    case 'flow':
      return { colour: MAP_COLOURS.flow, mark: 'line' };
    case 'osm-wetlands':
      return { colour: MAP_COLOURS.wetland, mark: 'waves' };
    case 'bank-risk':
      return atLevel(LEVELS[p.level], p.kind === 'char' ? 'broken-line' : 'line');
    case 'erosion-probability':
      return atLevel(LEVELS[p.class], 'stripes');
    case 'real-erosion':
      return atLevel(rateStep(p.erosion_m_per_yr), 'dot');
    case 'cegis-2026':
      return { colour: LEVEL_COLOURS[1], mark: 'outline' };
    case 'cegis-hotspots':
      return { colour: LEVEL_COLOURS[2], mark: 'dashed' };
    case 'canal-fill-risk':
      return atLevel(LEVELS[p.risk_class], 'stripes');
    case 'places':
      return { colour: MAP_COLOURS.place, mark: 'dot' };
    case 'field-reports':
      return { colour: MAP_COLOURS.report, mark: 'pin' };
    case 'microzones':
      return { colour: MAP_COLOURS.zone, mark: 'dashed' };
    case 'aoi':
      return { colour: MAP_COLOURS.frame, mark: 'outline' };
    case 'admin-boundaries':
      return { colour: MAP_COLOURS.border, mark: p.canalwatch_boundary_level === 'ADM4' ? 'dashed' : 'line' };
  }
}

/** Both languages at once. Digits and units in the Bangla text become Bangla; names such as Sentinel-2 stay as they are. */
export const words = (en: string, bn: string): string => say(en, bnNumbers(bn));

/** "About 7 in 10": how many of the places that people looked at were right. Null when nobody has looked yet. */
export const rightInTen = (checked: any): number | null =>
  Number(checked?.checked) > 0 ? Math.round((10 * Number(checked.right)) / Number(checked.checked)) : null;

const row = (mark: MapMark, en: string, bn: string): LegendRow => ({ colour: mark.colour, mark: mark.mark, label: words(en, bn) });

/** What the open satellite check itself adds under the marks: its river, and the parts it could not compare. */
export const checkLegend = (): LegendRow[] => [
  row({ colour: MAP_COLOURS.riverSeen, mark: 'fill' }, 'Water in the later picture', 'পরের ছবিতে পানি'),
  row({ colour: MAP_COLOURS.notCompared, mark: 'stripes' }, 'Not compared (cloud or no picture)', 'তুলনা হয়নি (মেঘ বা ছবি নেই)'),
];

/** What has been loaded for the layers. useWorkspace() has all of it under these names. */
export interface LayerData {
  osmWaterways?: any;
  osmWetlands?: any;
  adminBoundaries?: any;
  microzones?: any;
  observations?: any[];
  observationsState?: string;
  realErosion?: any;
  erosionProb?: any;
  bankRisk?: any;
  cegisHotspots?: any;
  cegis2026?: any;
  canalFillForecast?: any;
  pondLoss?: any;
}

export interface LayerEntry extends LayerInfo {
  /** What the server sent for this layer: how many, of which dates. Empty until the data is there. */
  now: string[];
}

const BOTH: ReadonlyArray<ModuleId> = ['charlife', 'canalwatch'];
const RIVERS: ReadonlyArray<ModuleId> = ['charlife'];
const CANALS: ReadonlyArray<ModuleId> = ['canalwatch'];

const count = (collection: any): number | null => (Array.isArray(collection?.features) ? collection.features.length : null);
const sitesOf = (collection: any): number => Object.keys(collection?.metadata?.sites || {}).length;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (names: string[]) => new Intl.ListFormat(say('en', 'bn')).format(names);

/** A test result such as 0.82: shown two places, one that eroded and one that did not, how often the right one is picked. */
const pairs = (auc: unknown): number => Math.round(10 * parseFloat(String(auc)));

/**
 * All layers in the order of the layer list. Call it while drawing (it speaks the page language), with useWorkspace() to
 * have the numbers of the loaded layers in it, or with nothing.
 */
export function layerCatalog(data: LayerData = {}): LayerEntry[] {
  const layers: Record<LayerKey, Omit<LayerEntry, 'key'>> = {
    // ---- what was seen
    'water-loss': {
      name: words('Water became land', 'পানি থেকে মাটি'),
      group: 'change',
      modules: BOTH,
      legend: [row(markOf('water-loss'), 'Water became land', 'পানি থেকে মাটি')],
      about: words(
        'Water in the earlier picture, land in the later one. On a river this is often sand or a new char. In a canal or pond it can be the dry season, water plants or filling.',
        'আগের ছবিতে পানি ছিল, পরের ছবিতে মাটি। নদীতে এটি প্রায়ই বালু বা নতুন চর। খাল বা পুকুরে শুকনো মৌসুম, কচুরিপানা বা ভরাটের কারণেও এমন হতে পারে।',
      ),
      limits: compareLimits(),
      source: checkSource(),
      now: [],
    },
    'new-water': {
      name: words('Land became water', 'মাটি থেকে পানি'),
      group: 'change',
      modules: BOTH,
      legend: [row(markOf('new-water'), 'Land became water', 'মাটি থেকে পানি')],
      about: words(
        'Land in the earlier picture, water in the later one. The river may have cut into the bank or covered a sandbar. High water in the wet season looks the same.',
        'আগের ছবিতে মাটি ছিল, পরের ছবিতে পানি। নদী পাড় ভেঙে থাকতে পারে বা চর ডুবিয়ে থাকতে পারে। বর্ষায় পানি বাড়লেও একই রকম দেখায়।',
      ),
      limits: compareLimits(),
      source: checkSource(),
      now: [],
    },
    detail: {
      name: words('What is there instead of water', 'পানির জায়গায় এখন কী'),
      group: 'change',
      modules: BOTH,
      legend: [
        row(markOf('detail', { class: 'possible_bare_or_built_fill' }), 'Perhaps bare ground or buildings', 'হয়তো খালি মাটি বা স্থাপনা'),
        row(markOf('detail', { class: 'possible_vegetation_or_sediment_blockage' }), 'Perhaps plants or silt', 'হয়তো গাছপালা বা পলি'),
        row(markOf('detail', { class: 'possible_subpixel_water_fraction_decline_with_ndbi_support' }), 'Perhaps narrower, with more buildings', 'হয়তো সরু হয়েছে, স্থাপনা বেড়েছে'),
      ],
      about: words(
        'Where water went away, this shows what the later picture looks like there: bare ground and buildings, or plants and silt.',
        'যেখান থেকে পানি সরে গেছে, সেখানে পরের ছবিতে কী দেখা যায়: খালি মাটি ও স্থাপনা, নাকি গাছপালা ও পলি।',
      ),
      limits: words(
        'Worked out from the colours of the picture, so it can be wrong. These areas can lie on top of each other: do not add them up.',
        'ছবির রঙ থেকে হিসাব করা, তাই ভুল হতে পারে। এলাকাগুলো একটি আরেকটির ওপর পড়তে পারে, তাই আয়তন যোগ করবেন না।',
      ),
      source: checkSource(),
      now: [],
    },
    'high-vv': {
      name: words('Radar signs of new structures', 'রাডারে নতুন স্থাপনার চিহ্ন'),
      group: 'change',
      modules: BOTH,
      legend: [
        row(markOf('high-vv'), 'Strong new radar echo', 'রাডারে নতুন জোরালো প্রতিফলন'),
        row(markOf('high-vv', { class: 'possible_subpixel_fill_with_sar_structure_support' }), 'Less water and a new echo, perhaps filling', 'পানি কমেছে, নতুন প্রতিফলনও আছে, হয়তো ভরাট'),
      ],
      about: words(
        'Here the radar echo became much stronger between the two pictures. New buildings, embankments or filled ground can do that.',
        'দুই ছবির মাঝে এখানে রাডারের প্রতিফলন অনেক বেড়েছে। নতুন ভবন, বাঁধ বা ভরাট মাটিতে এমন হতে পারে।',
      ),
      limits: words(
        'Not proof of construction: other things can reflect radar strongly too. Only checks that use radar pictures have this layer.',
        'এটি নির্মাণের প্রমাণ নয়: অন্য কিছুও রাডারে জোরালো দেখাতে পারে। শুধু রাডার ছবি ব্যবহার করা পর্যবেক্ষণে এই স্তর থাকে।',
      ),
      source: words('Sentinel-1 radar, compared by HydroLens', 'Sentinel-1 রাডার, তুলনা করেছে HydroLens'),
      now: [],
    },
    'ml-prob': {
      name: words('AI land check', 'এআই দিয়ে ভূমি যাচাই'),
      group: 'change',
      modules: BOTH,
      legend: [row(markOf('ml-prob'), 'Marked by the AI model', 'এআই মডেলের চিহ্ন')],
      about: words(
        'An AI model looks at the same pictures and marks bare or built-up ground, and ground covered by plants. It appears after you start the AI check.',
        'একটি এআই মডেল একই ছবি দেখে খালি বা নির্মিত জমি এবং গাছপালায় ঢাকা জায়গা চিহ্নিত করে। এআই যাচাই চালু করার পরে এটি দেখা যায়।',
      ),
      limits: words(
        'It says what the ground looks like, not why it changed. Check on the ground before you act on it.',
        'জায়গাটি দেখতে কেমন তা বলে, কেন বদলেছে তা নয়। কিছু করার আগে মাঠে যাচাই করুন।',
      ),
      source: words('HydroLens AI model (U-Net, or a simpler one where U-Net is not installed)', 'HydroLens-এর এআই মডেল (ইউ-নেট, আর ইউ-নেট না থাকলে সরল মডেল)'),
      now: [],
    },
    'pond-loss': pondLayer(data.pondLoss),

    // ---- water on the map
    'osm-waterways': {
      name: words('Rivers and canals', 'নদী ও খাল'),
      group: 'water',
      modules: BOTH,
      legend: [row(markOf('osm-waterways'), 'River, canal (khal), stream or drain', 'নদী, খাল, ছড়া বা নালা')],
      about: words(
        'Rivers, canals, streams and drains as volunteers drew them on OpenStreetMap.',
        'নদী, খাল, ছড়া ও নালা, স্বেচ্ছাসেবকেরা OpenStreetMap-এ যেভাবে এঁকেছেন।',
      ),
      limits: words(
        'Some are missing or out of date, and rivers move. The lines are not legal boundaries.',
        'কিছু বাদ পড়তে পারে বা পুরোনো হতে পারে, আর নদী জায়গা বদলায়। এই রেখা আইনি সীমানা নয়।',
      ),
      source: osmSource(),
      now: mappedLength(data.osmWaterways),
    },
    flow: {
      name: words('Flow direction', 'স্রোতের দিক'),
      group: 'water',
      modules: BOTH,
      legend: [row(markOf('flow'), 'Which way the water runs', 'পানি কোন দিকে বয়')],
      about: words(
        'Moving strokes show which way a river or canal runs, the way OpenStreetMap has it.',
        'চলমান রেখা দেখায় নদী বা খাল কোন দিকে বয়, OpenStreetMap-এ যেমন আছে।',
      ),
      limits: words(
        'A sign for the direction only, not a measured speed. Near the sea the tide can turn the flow around.',
        'শুধু দিকের চিহ্ন, স্রোতের মাপা গতি নয়। সাগরের কাছে জোয়ারে স্রোত উল্টো দিকেও যেতে পারে।',
      ),
      source: osmSource(),
      now: [],
    },
    'osm-wetlands': {
      name: words('Wetlands, beels and haors', 'জলাভূমি, বিল ও হাওর'),
      group: 'water',
      modules: BOTH,
      legend: [row(markOf('osm-wetlands'), 'Wetland, beel or haor', 'জলাভূমি, বিল বা হাওর')],
      about: words(
        'Wetlands that volunteers drew on OpenStreetMap, cut off at the edge of the watched area.',
        'স্বেচ্ছাসেবকেরা OpenStreetMap-এ যেসব জলাভূমি এঁকেছেন। পর্যবেক্ষণ এলাকার কিনারায় কেটে দেখানো হয়।',
      ),
      limits: words(
        'For reference only, not an official or legal boundary. Where nothing is drawn there can still be a wetland.',
        'শুধু ধারণার জন্য, সরকারি বা আইনি সীমানা নয়। কিছু আঁকা না থাকলেও সেখানে জলাভূমি থাকতে পারে।',
      ),
      source: osmSource(),
      now: wetlandCount(data.osmWetlands),
    },

    // ---- forecasts and yearly rates
    'bank-risk': bankRiskLayer(data.bankRisk),
    'erosion-probability': erosionChanceLayer(data.erosionProb),
    'real-erosion': {
      name: words('Past bank erosion, 2000–2019', 'আগের নদীভাঙন, ২০০০–২০১৯'),
      group: 'risk',
      modules: RIVERS,
      legend: [
        row(markOf('real-erosion', { erosion_m_per_yr: 0 }), 'Under 5 m a year', 'বছরে ৫ মিটারের কম'),
        row(markOf('real-erosion', { erosion_m_per_yr: 5 }), '5 to 15 m a year', 'বছরে ৫ থেকে ১৫ মিটার'),
        row(markOf('real-erosion', { erosion_m_per_yr: 15 }), '15 to 30 m a year', 'বছরে ১৫ থেকে ৩০ মিটার'),
        row(markOf('real-erosion', { erosion_m_per_yr: 30 }), '30 m a year or more', 'বছরে ৩০ মিটার বা বেশি'),
      ],
      about: words(
        'How much bank the river took in an average year, measured in Landsat pictures. Each chain of dots stands for about 10 km of river.',
        'নদী বছরে গড়ে কত মিটার পাড় ভেঙেছে, ল্যান্ডস্যাটের ছবিতে মাপা। বিন্দুর প্রতিটি সারি প্রায় ১০ কিমি নদীর গড়।',
      ),
      limits: words(
        'An average of past years for a first look. It is not a forecast, and it does not show the exact spot.',
        'আগের বছরগুলোর গড়, শুধু প্রাথমিক ধারণার জন্য। এটি পূর্বাভাস নয়, নির্দিষ্ট জায়গাও দেখায় না।',
      ),
      source: 'REAL, Langhorst & Pavelsky 2022 (CC BY 4.0)',
      now: realErosionCount(data.realErosion),
    },
    'cegis-2026': {
      name: words('Official erosion forecast 2026 (CEGIS)', 'সরকারি ভাঙন পূর্বাভাস ২০২৬ (সিইজিআইএস)'),
      group: 'risk',
      modules: RIVERS,
      legend: [row(markOf('cegis-2026'), 'Upazila where CEGIS expects erosion', 'যে উপজেলায় সিইজিআইএস ভাঙনের আশঙ্কা করছে')],
      about: words(
        'Where the research centre CEGIS expects erosion in 2026: 11 areas, about 988 hectares in all.',
        '২০২৬ সালে কোথায় ভাঙন হতে পারে, গবেষণা প্রতিষ্ঠান সিইজিআইএস-এর হিসাবে: ১১টি এলাকা, মোট প্রায় ৯৮৮ হেক্টর।',
      ),
      limits: words(
        'Only the names of the upazilas were published. Each shape is the main river inside that upazila, not the exact bank.',
        'শুধু উপজেলার নাম প্রকাশিত হয়েছে। তাই প্রতিটি আকার ওই উপজেলার ভেতরের মূল নদী, নির্দিষ্ট পাড় নয়।',
      ),
      source: words('CEGIS, as reported by bdnews24, 7 October 2026', 'সিইজিআইএস, বিডিনিউজ২৪-এর খবর, ৭ অক্টোবর ২০২৬'),
      now: cegisComparison(data.cegis2026),
    },
    'cegis-hotspots': {
      name: words('Older CEGIS forecast for the Jamuna, 2018/2019', 'যমুনার জন্য সিইজিআইএস-এর আগের পূর্বাভাস, ২০১৮/২০১৯'),
      group: 'risk',
      modules: RIVERS,
      legend: [row(markOf('cegis-hotspots'), 'Severe erosion was predicted here', 'এখানে তীব্র ভাঙনের পূর্বাভাস ছিল')],
      about: words(
        'Areas where CEGIS predicted severe erosion, in a forecast of 2018/2019 for the Water Development Board (BWDB).',
        'যেসব এলাকায় সিইজিআইএস তীব্র ভাঙনের পূর্বাভাস দিয়েছিল, পানি উন্নয়ন বোর্ডের (পাউবো) জন্য ২০১৮/২০১৯ সালে।',
      ),
      limits: words('Kept for reference. It is not a HydroLens forecast.', 'শুধু তথ্যের জন্য রাখা। এটি HydroLens-এর পূর্বাভাস নয়।'),
      source: words('CEGIS for BWDB, via Freihardt & Frey 2023 (CC BY 4.0)', 'পাউবোর জন্য সিইজিআইএস, Freihardt & Frey 2023 থেকে (CC BY 4.0)'),
      now: some(count(data.cegisHotspots), (n) => words(`${plural(n, 'area', 'areas')} on the Jamuna.`, `যমুনায় ${n}টি এলাকা।`)),
    },
    'canal-fill-risk': {
      name: words('Canals that may hold less water in 12 months', '১২ মাসে পানি কমতে পারে এমন খাল'),
      group: 'risk',
      modules: CANALS,
      legend: [
        // a place with few marked stretches also shows its highest tenth, from 10%, as "moderate" (canal_fill_forecast.py)
        row(markOf('canal-fill-risk', { risk_class: 'moderate' }), 'Moderate chance: under 30%', 'মাঝারি সম্ভাবনা: ৩০%-এর কম'),
        row(markOf('canal-fill-risk', { risk_class: 'high' }), 'High chance: 30 to 45%', 'বেশি সম্ভাবনা: ৩০ থেকে ৪৫%'),
        row(markOf('canal-fill-risk', { risk_class: 'very_high' }), 'Very high chance: 45% or more', 'খুব বেশি সম্ভাবনা: ৪৫% বা বেশি'),
      ],
      about: words(
        'Stretches of mapped canals where the satellite may see less water a year from now. This forecast is experimental.',
        'মানচিত্রে থাকা খালের যেসব অংশে এক বছর পরে স্যাটেলাইটে পানি কম দেখা যেতে পারে। এই পূর্বাভাস পরীক্ষামূলক।',
      ),
      limits: words(
        'It predicts less water, not filling. It also picks up seasonal fields, sandbars and silt, and in hand checks it found real filling no better than a guess.',
        'এটি পানি কমার পূর্বাভাস, ভরাটের নয়। মৌসুমি জমি, চর ও পলিও এতে ধরা পড়ে, আর হাতে যাচাইয়ে আসল ভরাট চিনতে এটি অনুমানের চেয়ে ভালো করেনি।',
      ),
      source: words('HydroLens AI forecast, experimental', 'HydroLens-এর এআই পূর্বাভাস, পরীক্ষামূলক'),
      now: canalStretches(data.canalFillForecast),
    },

    // ---- people and places
    places: {
      name: words('Watched places', 'পর্যবেক্ষণের এলাকা'),
      group: 'people',
      modules: BOTH,
      legend: [row(markOf('places'), 'A place HydroLens watches', 'HydroLens যে এলাকা দেখে')],
      about: words('Places that HydroLens checks with satellite pictures. Press one to open it.', 'যেসব এলাকা HydroLens স্যাটেলাইট ছবিতে দেখে। খুলতে একটিতে চাপ দিন।'),
      now: [],
    },
    'field-reports': {
      name: words('Field reports', 'মাঠের রিপোর্ট'),
      group: 'people',
      modules: BOTH,
      legend: [row(markOf('field-reports'), 'Report from someone at the spot', 'মাঠ থেকে কারও পাঠানো রিপোর্ট')],
      about: words(
        'What people saw at the spot and sent in. A filled pin has been checked by an official, a hollow pin not yet.',
        'মাঠে মানুষ যা দেখে পাঠিয়েছেন। ভরা পিন কর্মকর্তা যাচাই করেছেন, ফাঁপা পিন এখনো যাচাই হয়নি।',
      ),
      limits: words(
        'The note and photo of a report are shown after an official has checked it. Reports without a position are not on the map.',
        'কর্মকর্তা যাচাই করার পরে রিপোর্টের লেখা ও ছবি দেখানো হয়। অবস্থান ছাড়া পাঠানো রিপোর্ট মানচিত্রে থাকে না।',
      ),
      source: words('Sent in through HydroLens', 'HydroLens-এর মাধ্যমে পাঠানো'),
      now: reportCount(data),
    },
    microzones: {
      name: words('Local watch zones', 'স্থানীয় নজরদারি এলাকা'),
      group: 'people',
      modules: BOTH,
      legend: [row(markOf('microzones'), 'Watch zone', 'নজরদারি এলাকা')],
      about: words('Areas that officials drew to keep an eye on.', 'কর্মকর্তারা নজর রাখার জন্য যেসব এলাকা এঁকেছেন।'),
      limits: words('Their borders are not verified. They are not land or legal boundaries.', 'এগুলোর সীমানা যাচাই করা হয়নি। এগুলো জমির বা আইনি সীমানা নয়।'),
      now: some(count(data.microzones), (n) =>
        n === 0 ? words('No zone has been drawn here yet.', 'এখানে এখনো কোনো এলাকা আঁকা হয়নি।') : words(`${plural(n, 'zone', 'zones')} here.`, `এখানে ${n}টি এলাকা।`),
      ),
    },

    // ---- frames and borders
    aoi: {
      name: words('Edge of the watched area', 'পর্যবেক্ষণ এলাকার সীমা'),
      group: 'lines',
      modules: BOTH,
      legend: [row(markOf('aoi'), 'Corners of the watched area', 'পর্যবেক্ষণ এলাকার কোনা')],
      about: words('The four corners show which part of the map the satellite check covers.', 'চারটি কোনা দেখায় মানচিত্রের কতটুকু স্যাটেলাইট পর্যবেক্ষণে আছে।'),
      limits: words('An approximate area, not a legal boundary.', 'আনুমানিক এলাকা, আইনি সীমানা নয়।'),
      now: [],
    },
    'admin-boundaries': {
      name: words('Upazila and union borders', 'উপজেলা ও ইউনিয়নের সীমানা'),
      group: 'lines',
      modules: BOTH,
      legend: [
        row(markOf('admin-boundaries'), 'Upazila border', 'উপজেলার সীমানা'),
        row(markOf('admin-boundaries', { canalwatch_boundary_level: 'ADM4' }), 'Union border', 'ইউনিয়নের সীমানা'),
      ],
      about: words('Borders that help you find your way on the map.', 'মানচিত্রে জায়গা চিনতে সাহায্য করার জন্য সীমানা।'),
      limits: words('Simplified and for reference only, not legal land boundaries.', 'সরল করে আঁকা, শুধু ধারণার জন্য; আইনি জমির সীমানা নয়।'),
      source: 'geoBoundaries, BBS / OCHA (CC BY 3.0 IGO)',
      now: [
        ...some(data.adminBoundaries?.boundary_year_represented, (year) => words(`Borders as they were in ${year}.`, `${year} সালের সীমানা।`)),
        ...some(data.adminBoundaries?.feature_counts_by_level?.ADM4 ? data.adminBoundaries.sources?.ADM4?.boundary_year_represented : null, (year) => words(`Union borders as they were in ${year}.`, `ইউনিয়নের সীমানা ${year} সালের।`)),
      ],
    },
  };
  return (Object.keys(layers) as LayerKey[]).map((key) => ({ key, ...layers[key] }));
}

// ---------------------------------------------------------------- texts that several layers share

const compareLimits = () =>
  words(
    'A sign to check on the ground, not proof. Places under cloud, or without a picture, could not be compared.',
    'এটি প্রমাণ নয়, মাঠে যাচাই করার চিহ্ন। মেঘে ঢাকা বা ছবি নেই এমন জায়গা তুলনা করা যায়নি।',
  );
const checkSource = () => words('Sentinel-2, Sentinel-1 or Landsat pictures, compared by HydroLens', 'Sentinel-2, Sentinel-1 বা Landsat-এর ছবি, তুলনা করেছে HydroLens');
const osmSource = () => words('© OpenStreetMap contributors (ODbL 1.0)', '© OpenStreetMap-এর অবদানকারীরা (ODbL 1.0)');

// ---------------------------------------------------------------- layers and sentences made from the loaded data

/** One sentence, once the value it is made from is there. */
const some = <T>(value: T | null | undefined, sentence: (value: T) => string): string[] => (value === null || value === undefined ? [] : [sentence(value)]);

function mappedLength(waterways: any): string[] {
  const km = Number(waterways?.metadata?.mapped_length_km);
  if (!(km > 0)) return [];
  const length = km >= 10 ? Math.round(km) : Number(km.toFixed(1));
  return [words(`${length} km of rivers and canals are drawn in this area.`, `এই এলাকায় ${length} কিমি নদী ও খাল আঁকা আছে।`)];
}

const wetlandCount = (wetlands: any) =>
  some(count(wetlands), (n) =>
    n === 0
      ? words('No wetland is drawn in this area. That does not prove there is none.', 'এই এলাকায় কোনো জলাভূমি আঁকা নেই। তার মানে এই নয় যে এখানে জলাভূমি নেই।')
      : words(`${plural(n, 'wetland is', 'wetlands are')} drawn in this area.`, `এই এলাকায় ${n}টি জলাভূমি আঁকা আছে।`),
  );

const realErosionCount = (reaches: any) =>
  some(count(reaches), (n) => words(`${plural(n, 'river stretch', 'river stretches')} across Bangladesh.`, `সারা দেশে ${n}টি নদী-অংশ।`));

function canalStretches(forecast: any): string[] {
  if (!forecast) return [];
  const n = count(forecast.forward_risk_hotspots_geojson) ?? 0;
  if (n > 0) return [words(`${plural(n, 'stretch', 'stretches')} along mapped canals.`, `মানচিত্রে থাকা খাল বরাবর ${n}টি অংশ।`)];
  return [words('Nothing is marked here. The forecast is made for canal places that have satellite checks.', 'এখানে কিছু চিহ্নিত নেই। যেসব খাল এলাকার স্যাটেলাইট পর্যবেক্ষণ আছে, পূর্বাভাস তাদের জন্য করা হয়।')];
}

/** The server gives no more at once (useMapLayers). */
const MOST_REPORTS = 200;

function reportCount({ observations, observationsState }: LayerData): string[] {
  if (!observations || (observationsState !== undefined && observationsState !== 'ready')) return [];
  if (!observations.length) return [words('No report from here yet.', 'এখান থেকে এখনো কোনো রিপোর্ট আসেনি।')];
  const checked = observations.filter((o) => o?.status === 'field_verified').length;
  const cut = observations.length >= MOST_REPORTS;
  return [
    ...(cut ? [words(`Only the newest ${MOST_REPORTS} are shown.`, `শুধু সর্বশেষ ${MOST_REPORTS}টি দেখানো হচ্ছে।`)] : []),
    words(
      `${plural(observations.length, 'report', 'reports')} from here, ${checked} checked by an official.`,
      `এখান থেকে ${observations.length}টি রিপোর্ট, কর্মকর্তা যাচাই করেছেন ${checked}টি।`,
    ),
  ];
}

function cegisComparison(forecast: any): string[] {
  const inside = forecast?.metadata?.hydrolens_comparison?.of_which_inside_a_cegis_2026_area;
  const sentences = some(inside, (n) =>
    words(
      `Where HydroLens also watches the river, ${n} of its high-risk bank stretches lie inside these areas.`,
      `যেখানে HydroLens-ও নদীটি দেখে, সেখানে এর উচ্চ ঝুঁকির ${n}টি পাড়-অংশ এই এলাকাগুলোর ভেতরে পড়ে।`,
    ),
  );
  const uncovered: string[] = (forecast?.features || [])
    .filter((f: any) => f?.properties?.hydrolens_strips === 0 && f.properties.upazila)
    .map((f: any) => say(f.properties.upazila, f.properties.upazila_bn || f.properties.upazila));
  if (uncovered.length) sentences.push(words(`HydroLens does not cover ${list(uncovered)} yet.`, `HydroLens এখনো ${list(uncovered)} দেখে না।`));
  return sentences;
}

/** How well the forecasts did on river stretches they had never seen; a newer figure from the server replaces these. */
const TESTED = { bank: 0.82, teesta: 0.7, typical: 21, chance: '0.91–0.92', simple: '0.80–0.85' };

export function bankRiskTest(meta?: any) {
  const skill = meta?.skill || {};
  const bank = Number(skill.held_out_auc || TESTED.bank).toFixed(2);
  const teesta = Number(skill.teesta_held_out_auc || TESTED.teesta).toFixed(2);
  return { bank, teesta, typical: skill.base_rate_pct ?? TESTED.typical, bankPairs: pairs(bank), teestaPairs: pairs(teesta) };
}

export function erosionChanceTest(meta?: any) {
  const range = (value: unknown, known: string) => String(value || known).replace('-', '–');
  const model = range(meta?.skill?.held_out_auc, TESTED.chance);
  const simple = range(meta?.skill?.best_baseline_auc, TESTED.simple);
  return { model, simple, modelPairs: pairs(model), simplePairs: pairs(simple) };
}

function bankRiskLayer(strips: any): Omit<LayerEntry, 'key'> {
  const test = bankRiskTest(strips?.metadata);
  const level = (name: string) => markOf('bank-risk', { level: name });
  const unscored = (strips?.features || []).some((f: any) => markOf('bank-risk', f?.properties).step === undefined);
  return {
    name: words('Which banks to check first', 'কোন পাড় আগে দেখবেন'),
    group: 'risk',
    modules: RIVERS,
    legend: [
      row(level('low'), 'Low: under 10%', 'কম: ১০%-এর নিচে'),
      row(level('moderate'), 'Moderate: 10 to 22%', 'মাঝারি: ১০ থেকে ২২%'),
      row(level('high'), 'High: 22 to 40%', 'বেশি: ২২ থেকে ৪০%'),
      row(level('very_high'), 'Very high: 40% or more', 'খুব বেশি: ৪০% বা বেশি'),
      row(markOf('bank-risk', { level: 'moderate', kind: 'char' }), 'Broken line: edge of a char', 'কাটা রেখা: চরের কিনারা'),
      ...(unscored ? [row(level(''), 'No score', 'হিসাব করা যায়নি')] : []),
    ],
    about: words(
      'How likely it is that the bank moves back more than 50 m by next year. Each line is 250 m of bank: go to the “very high” ones first.',
      'আগামী বছরের মধ্যে পাড় ৫০ মিটারের বেশি ভাঙার সম্ভাবনা কতটা। প্রতিটি রেখা ২৫০ মিটার পাড়: আগে “খুব বেশি” চিহ্নিত পাড়ে যান।',
    ),
    limits: words(
      `A forecast from past bank movement and an AI model (U-Net). The colour says how likely, not how far. In tests on new river stretches it told a bank that moved from one that did not in about ${test.bankPairs} of 10 pairs (AUC ${test.bank}); on the Teesta in about ${test.teestaPairs} of 10 (${test.teesta}, weak). Chances run from 2% to 55%, and a typical bank has ${test.typical}%. Banks that have stopped moving, because they are protected or stable, count as less risky.`,
      `পাড়ের আগের সরে যাওয়া ও একটি এআই মডেল (ইউ-নেট) থেকে করা পূর্বাভাস। রঙ দেখায় সম্ভাবনা কত, কত দূর ভাঙবে তা নয়। নতুন নদী-অংশে পরীক্ষায়, একটি ভাঙা ও একটি না-ভাঙা পাড়ের মধ্যে ১০ বারে প্রায় ${test.bankPairs} বার ঠিকটি চিনেছে (এইউসি ${test.bank}); তিস্তায় প্রায় ${test.teestaPairs} বার (${test.teesta}, দুর্বল)। সম্ভাবনা ২% থেকে ৫৫% পর্যন্ত হয়, সাধারণ পাড়ে ${test.typical}%। যেসব পাড় সরা বন্ধ করেছে (সুরক্ষিত বা স্থির), সেগুলোর ঝুঁকি কম ধরা হয়।`,
    ),
    source: words('HydroLens forecast from satellite water maps', 'স্যাটেলাইটের পানির মানচিত্র থেকে HydroLens-এর পূর্বাভাস'),
    now: some(count(strips), (n) =>
      words(`${n} stretches of bank on ${plural(sitesOf(strips), 'part', 'parts')} of the rivers.`, `নদীর ${sitesOf(strips)}টি অংশে ${n}টি পাড়-অংশ।`),
    ),
  };
}

function erosionChanceLayer(areas: any): Omit<LayerEntry, 'key'> {
  const test = erosionChanceTest(areas?.metadata);
  return {
    name: words('Chance of erosion next year (AI)', 'আগামী বছর ভাঙনের সম্ভাবনা (এআই)'),
    group: 'risk',
    modules: RIVERS,
    legend: [
      row(markOf('erosion-probability', { class: 'moderate' }), '20 to 40%', '২০ থেকে ৪০%'),
      row(markOf('erosion-probability', { class: 'high' }), '40 to 60%', '৪০ থেকে ৬০%'),
      row(markOf('erosion-probability', { class: 'very high' }), '60% or more', '৬০% বা বেশি'),
    ],
    about: words(
      'How likely it is that land, chars included, is river after the next monsoon. An AI model (U-Net) works it out from four years of satellite water maps.',
      'আগামী বর্ষার পরে কোনো জমি (চরসহ) নদী হয়ে যাওয়ার সম্ভাবনা কতটা। একটি এআই মডেল (ইউ-নেট) চার বছরের স্যাটেলাইট পানির মানচিত্র থেকে এটি হিসাব করে।',
    ),
    limits: words(
      `It shows where erosion is likely, not the exact bank line, and it misses sudden new channels. In tests on new river stretches it told land that eroded from land that did not in about ${test.modelPairs} of 10 pairs (AUC ${test.model}); simple methods managed about ${test.simplePairs} of 10 (${test.simple}).`,
      `কোথায় ভাঙন হতে পারে তা দেখায়, পাড়ের নির্দিষ্ট রেখা নয়; হঠাৎ নতুন ধারা তৈরি হলে ধরতে পারে না। নতুন নদী-অংশে পরীক্ষায়, একটি ভাঙা ও একটি না-ভাঙা জমির মধ্যে ১০ বারে প্রায় ${test.modelPairs} বার ঠিকটি চিনেছে (এইউসি ${test.model}); সরল পদ্ধতিতে প্রায় ${test.simplePairs} বার (${test.simple})।`,
    ),
    source: words('HydroLens AI forecast from satellite water maps', 'স্যাটেলাইটের পানির মানচিত্র থেকে HydroLens-এর এআই পূর্বাভাস'),
    now: some(count(areas), (n) => {
      const sites = sitesOf(areas);
      return sites
        ? words(`${plural(n, 'area', 'areas')} on ${plural(sites, 'river stretch', 'river stretches')}, chars included.`, `${sites}টি নদী-অংশে ${n}টি এলাকা, চরসহ।`)
        : words(`${plural(n, 'area', 'areas')}, chars included.`, `চরসহ ${n}টি এলাকা।`);
    }),
  };
}

function pondLayer(ponds: any): Omit<LayerEntry, 'key'> {
  const tiers = ponds?.meta?.tiers;
  const all: any[] = ponds?.features || [];
  const back = all.filter((f) => f?.properties?.recheck_status === 'water_back').length;
  // "3 here, about 7 in 10 right": only when the server has counted and checked them
  const evidence = (tier: 'strong' | 'possible'): [string, string] => {
    const here = tiers?.spots?.[tier];
    const right = rightInTen(tiers?.[tier]);
    const en = [here === undefined ? '' : `${here} here`, right === null ? '' : `about ${right} in 10 right`].filter(Boolean).join(', ');
    const bn = [here === undefined ? '' : `এখানে ${here}টি`, right === null ? '' : `১০টির মধ্যে প্রায় ${right}টি সঠিক`].filter(Boolean).join(', ');
    return [en && ` (${en})`, bn && ` (${bn})`];
  };
  const [strongEn, strongBn] = evidence('strong');
  const [weakEn, weakBn] = evidence('possible');
  const water = all.length ? [` (${back} here)`, ` (এখানে ${back}টি)`] : ['', ''];
  return {
    name: words('Ponds and wetlands that lost water', 'পানি হারানো পুকুর ও জলাভূমি'),
    group: 'change',
    modules: CANALS,
    legend: [
      row(markOf('pond-loss', { tier: 'strong' }), `Strong sign, check first${strongEn}`, `জোরালো চিহ্ন, আগে যাচাই করুন${strongBn}`),
      row(markOf('pond-loss', { tier: 'possible' }), `Weaker sign, possible${weakEn}`, `দুর্বল চিহ্ন, সম্ভাব্য${weakBn}`),
      row(markOf('pond-loss', { tier: 'strong', recheck_status: 'water_back' }), `Faded: water seen again after the monsoon${water[0]}`, `হালকা রঙ: বর্ষার পরে আবার পানি দেখা গেছে${water[1]}`),
    ],
    about: words(
      'Ponds and wetlands of 0.3 to 100 hectares that held water most of the year before, but rarely in the year after. Big rivers are left out. Each spot is looked at again after the monsoon.',
      '০.৩ থেকে ১০০ হেক্টরের পুকুর ও জলাভূমি, যেখানে আগে প্রায় সারা বছর পানি ছিল, কিন্তু পরের বছরে খুব কম ছিল। বড় নদী বাদ দেওয়া হয়েছে। বর্ষার পরে প্রতিটি জায়গা আবার দেখা হয়।',
    ),
    limits: words(
      'Places to check, not proof. “Right” means that people found the place filled or choked by plants. Weaker signs are wrong more often than right, so they stay hidden until you ask for them.',
      'এগুলো যাচাইয়ের জায়গা, প্রমাণ নয়। “সঠিক” মানে মানুষ দেখে জায়গাটি ভরাট বা গাছপালায় আটকানো পেয়েছে। দুর্বল চিহ্ন ঠিকের চেয়ে ভুলই বেশি হয়, তাই আপনি না চাইলে দেখানো হয় না।',
    ),
    source: words('A full year of Sentinel-2 and Sentinel-1 pictures before and after, compared by HydroLens', 'আগের ও পরের পুরো এক বছরের Sentinel-2 ও Sentinel-1 ছবি, তুলনা করেছে HydroLens'),
    now: pondFacts(ponds),
  };
}

function pondFacts(ponds: any): string[] {
  if (!ponds) return [];
  const shown = count(ponds) ?? 0;
  if (ponds.meta?.status === 'not_built') return [words('Not yet made for this place.', 'এই এলাকার জন্য এখনো তৈরি হয়নি।')];
  if (!shown) return [words('No ponds or wetlands are marked here.', 'এখানে কোনো পুকুর বা জলাভূমি চিহ্নিত নেই।')];
  const found = Number(ponds.meta?.spots_found) || shown;
  const from = longDate(ponds.meta?.before_scene);
  const to = longDate(ponds.meta?.after_scene);
  return [
    found > shown
      ? words(`The ${shown} highest-scoring of ${found} marked spots are kept.`, `চিহ্নিত ${found}টি জায়গার মধ্যে সবচেয়ে বেশি স্কোরের ${shown}টি রাখা হয়েছে।`)
      : words(`${plural(shown, 'marked spot', 'marked spots')}.`, `${shown}টি চিহ্নিত জায়গা।`),
    ...(from && to ? [words(`Compared: before ${from} and after ${to}.`, `তুলনা: ${from} এর আগে ও ${to} এর পরে।`)] : []),
  ];
}
