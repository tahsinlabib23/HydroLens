/** How the visits of people to this place could test one satellite check. Counts only, from the server's own answer. */

export type NotUsed = 'other-day' | 'not-seen' | 'other-kind' | 'for-tuning' | 'too-near' | 'place-unsure';

export interface FieldTest {
  /** checks on the ground that an official has confirmed at this place */
  visits: number;
  /** how many of them can test this satellite check */
  used: number;
  /** and in how many of those the satellite check said the same */
  agree: number;
  notUsed: Array<{ why: NotUsed; count: number }>;
  /** a visit counts only this many days or fewer from the later picture */
  days: number;
}

const WHY: Array<[NotUsed, string[]]> = [
  ['other-day', ['excluded_time_or_missing_time']],
  ['not-seen', ['excluded_without_valid_pixels']],
  ['other-kind', ['excluded_class']],
  ['place-unsure', ['excluded_incomplete_accuracy_support', 'excluded_spatially_ambiguous_accuracy_support', 'excluded_large_support_window']],
  ['for-tuning', ['excluded_calibration_role']],
  ['too-near', ['excluded_spatial_proximity']],
];

export function fieldTestOf(answer: any): FieldTest {
  const counts = answer?.counts || {};
  const hits = answer?.confusion_matrix || {};
  const n = (value: unknown) => Math.max(0, Number(value) || 0);
  return {
    visits: n(counts.field_verified_records),
    used: n(counts.used),
    agree: n(hits.true_positive) + n(hits.true_negative),
    notUsed: WHY.map(([why, keys]) => ({ why, count: keys.reduce((sum, key) => sum + n(counts[key]), 0) })).filter((r) => r.count > 0),
    days: n(answer?.max_time_delta_days) || 5,
  };
}
