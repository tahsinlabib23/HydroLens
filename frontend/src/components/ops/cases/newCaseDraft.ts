import { localise, say } from '../../../i18n/localise.ts';
import type { ObservationItem, RegionItem } from '../../../types/canalwatch';
import { featureBboxCenter, formatHectares, longDate } from '../../../utils/format.ts';
import type { Spot as MarkedSpot } from '../../map/workspace/spotRows.ts';
import { AGENCIES } from '../agencies.ts';
import type { NewCaseDraft } from '../deskStore.ts';
import { kindChoices } from './caseKinds.ts';
import { fileNumber } from './caseSteps.ts';
import { writeSpot, type Spot } from './spotText.ts';

const EMPTY = { picked: null, title: '', ownTitle: false, category: 'other', spot: '', areaHa: null, checkId: null, reportNote: '' };

/** The note without the words that came from a field report. */
function ownNotes({ notes, reportNote }: NewCaseDraft): string {
  if (!reportNote || notes.includes(reportNote)) return notes.replace(reportNote, '').trim();
  // corrected by hand, or cut off at the end: what still stands under the number of that report goes
  const head = reportNote.slice(0, reportNote.indexOf(':') + 1);
  const words = new Set(reportNote.split('\n').filter(Boolean));
  return notes
    .split('\n')
    .filter((line) => !line.startsWith(head) && !words.has(line))
    .join('\n')
    .trim();
}

export const freshDraft = (region: Pick<RegionItem, 'id'>): NewCaseDraft => ({ ...EMPTY, regionId: region.id, from: 'mark', agency: AGENCIES[0], notes: '', withCheck: true });

/** What the user wrote stays; what came from a mark or a report goes when the case starts from something else. */
export const startFrom = (draft: NewCaseDraft, from: NewCaseDraft['from'], regionId = draft.regionId): NewCaseDraft => ({
  ...draft,
  ...EMPTY,
  ...(draft.ownTitle ? { title: draft.title, ownTitle: true } : {}),
  notes: ownNotes(draft),
  regionId,
  from,
});

const kindName = (id: string) => kindChoices().find((kind) => kind.id === id)?.name ?? '';
const titled = (draft: NewCaseDraft, suggestion: string) => (draft.ownTitle ? {} : { title: String(localise(suggestion)) });

/** A marked spot gives the case its kind, its exact place and its area. */
export function fromMark(draft: NewCaseDraft, mark: MarkedSpot, inside: { lat: number; lng: number }, checkId: string | null = null): NewCaseDraft {
  const category = mark.kind === 'loss' ? 'water_to_land' : 'land_to_water';
  const areaHa = mark.areaM2 === null ? null : Math.round(mark.areaM2) / 10_000;
  return {
    ...draft,
    ...titled(draft, [kindName(category), areaHa === null ? '' : formatHectares(areaHa)].filter(Boolean).join(', ')),
    picked: String(mark.index),
    checkId,
    category,
    areaHa,
    spot: writeSpot({ lat: inside.lat, lon: inside.lng }),
  };
}

export function spotOfReport(report: ObservationItem): Spot | null {
  const middle = report.geometry_json ? featureBboxCenter({ geometry: report.geometry_json }) : null;
  if (report.geometry_json?.type === 'Point') return { lat: report.geometry_json.coordinates[1], lon: report.geometry_json.coordinates[0] };
  return middle && { lat: middle.lat, lon: middle.lng };
}

/** A field report gives its kind and place; its number, date and words go into the note, so that it can be found again. */
export function fromReport(draft: NewCaseDraft, report: ObservationItem): NewCaseDraft {
  const known = kindChoices().some((kind) => kind.id === report.category);
  const spot = spotOfReport(report);
  const number = fileNumber(report.id);
  const seen = longDate(report.observed_at || report.created_at);
  const words = `${say(`Field report ${number}, ${seen}`, `মাঠের রিপোর্ট ${number}, ${seen}`)}: ${report.note ?? ''}`.trim();
  return {
    ...draft,
    ...titled(draft, known ? kindName(report.category) : (report.note ?? '')),
    picked: report.id,
    category: known ? report.category : 'other',
    areaHa: null,
    spot: spot ? writeSpot(spot) : '',
    reportNote: words,
    notes: [ownNotes(draft), words].filter(Boolean).join('\n').slice(0, 2000),
  };
}
