import { say } from '../../i18n/localise.ts';

/** The levels of the cut through the delta, from the clouds down. */
export const LEVELS = ['sky', 'surface', 'ground', 'memory', 'outlook'] as const;
export type LevelId = (typeof LEVELS)[number];

export const sectionId = (id: LevelId) => `level-${id}`;
export const headingId = (id: LevelId) => `level-${id}-title`;

/** One or two words for the staff gauge. The headings on the page say it in full. */
export const shortName = (id: LevelId) =>
  ({
    sky: say('Rain', 'বৃষ্টি'),
    surface: say('Water', 'পানি'),
    ground: say('Ground', 'মাটি'),
    memory: say('40 years', '৪০ বছর'),
    outlook: say('Next', 'সামনে'),
  })[id];

/** The ground colour of each level: cloud, river, earth, deep water, night. All dark enough for the same text colours. */
export const TONE: Record<LevelId, string> = {
  sky: '#0d2226',
  surface: '#07272d',
  ground: '#15120c',
  memory: '#06181c',
  outlook: '#04100f',
};
