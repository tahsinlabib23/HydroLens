import type { Role } from '../../../api/client';
import { say } from '../../../i18n/localise.ts';

export type CaseStep = 'open' | 'assigned' | 'field_verified' | 'resolved' | 'false_alarm';

/** One line of a case's history. The server only ever adds lines. */
export interface CaseEvent {
  id: string;
  actor_name: string;
  actor_role: string;
  from_status: CaseStep | null;
  to_status: CaseStep;
  agency: string | null;
  officer: string | null;
  note: string | null;
  created_at: string;
}

export interface OpsCase {
  id: string;
  region_id: string;
  analysis_id: string | null;
  title: string;
  category: string;
  area_ha: number | null;
  status: CaseStep;
  assigned_agency: string;
  assigned_officer: string | null;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  next_steps: CaseStep[];
  /** the name of the place, also of one that is not on the public list */
  label?: string | null;
  label_bn?: string | null;
  district?: string | null;
  district_bn?: string | null;
  days_open?: number | null;
  /** the citizen's report the case was opened from */
  observation_id?: string | null;
  report?: { code: string; category: string; has_photo: boolean } | null;
  /** only when one case is asked for */
  events?: CaseEvent[];
}

/** Along the river; the false alarm is its side arm. */
export const STEPS: readonly CaseStep[] = ['open', 'assigned', 'field_verified', 'resolved', 'false_alarm'];
const PLACE: Record<CaseStep, number> = { open: 0, assigned: 1, field_verified: 2, resolved: 3, false_alarm: 3 };

export const isClosed = (step: CaseStep) => step === 'resolved' || step === 'false_alarm';

/** The same names as in the case file (PDF) the server makes. */
export function stepName(step: string): string {
  const names: Record<CaseStep, string> = {
    open: say('Open', 'খোলা'),
    assigned: say('Assigned', 'দায়িত্ব দেওয়া হয়েছে'),
    field_verified: say('Field checked', 'মাঠে দেখা হয়েছে'),
    resolved: say('Resolved', 'মিটেছে'),
    false_alarm: say('False alarm', 'ভুল সতর্কতা'),
  };
  return names[step as CaseStep] ?? step;
}

/** What the button for the next step says. */
export function stepAction(to: CaseStep, from: CaseStep): string {
  if (to === 'assigned') return from === 'field_verified' ? say('Send back for another check', 'আবার দেখতে পাঠান') : say('Assign to officer', 'কর্মকর্তাকে দায়িত্ব দিন');
  if (to === 'field_verified') return say('Mark as field checked', 'মাঠে দেখা হয়েছে লিখুন');
  if (to === 'resolved') return say('Close as resolved', 'মিটেছে বলে বন্ধ করুন');
  if (to === 'false_alarm') return say('Close as false alarm', 'ভুল সতর্কতা বলে বন্ধ করুন');
  return say('Open again', 'আবার খুলুন');
}

/** The lowest role the server accepts for a step (canalwatchai/cases.py). The server decides; this only says it beforehand. */
export const roleForStep = (to: CaseStep): Role => (to === 'field_verified' ? 'field_inspector' : 'upazila_reviewer');

/** The first eight characters, in capitals: the number printed on the server's PDF. */
export const fileNumber = (id: string) => id.slice(0, 8).toUpperCase();

/**
 * When the case reached each step, in its present round. Sending it back or opening it again empties the steps after
 * that one, as the river of the case file does.
 */
export function wayOf(events: CaseEvent[]): { reached: Partial<Record<CaseStep, CaseEvent>>; rounds: number } {
  const reached: Partial<Record<CaseStep, CaseEvent>> = {};
  let rounds = 1;
  for (const event of events) {
    const { from_status: from, to_status: to } = event;
    if (from === to) continue; // a note, or another officer
    for (const step of STEPS) if (PLACE[step] >= PLACE[to]) delete reached[step];
    reached[to] = event;
    if (to === 'open' && from) rounds += 1;
  }
  return { reached, rounds };
}

/** Whole days between two moments, counted as 24 hours each. */
export const daysBetween = (from: string, to: number) => Math.max(0, Math.floor((to - Date.parse(from)) / 86_400_000));

export function daysInWords(days: number): string {
  if (!Number.isFinite(days)) return '';
  if (days < 1) return say('today', 'আজ');
  return say(`${days} ${days === 1 ? 'day' : 'days'}`, `${days} দিন`);
}

/** How many cases stand at each step. */
export function countSteps(cases: OpsCase[]): Record<CaseStep, number> {
  const counts: Record<CaseStep, number> = { open: 0, assigned: 0, field_verified: 0, resolved: 0, false_alarm: 0 };
  for (const c of cases) if (c.status in counts) counts[c.status] += 1;
  return counts;
}
