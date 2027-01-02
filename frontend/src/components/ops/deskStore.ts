import { useSyncExternalStore } from 'react';
import type { FieldSpot } from '../../api/client';
import type { CaseStep } from './cases/caseSteps.ts';

export type DeskPart = 'cases' | 'visits' | 'log' | 'duties' | 'accounts';

/** What is typed into a case file but not sent yet. A missing name means: as it is in the case. */
export interface CaseDraft {
  note: string;
  officer?: string;
  agency?: string;
}

/** A case that is being written. */
export interface NewCaseDraft {
  regionId: string;
  from: 'mark' | 'report' | 'other';
  /** the marked spot (its number in the check) or the field report it starts from */
  picked: string | null;
  title: string;
  /** typed by the user, so nothing may overwrite it */
  ownTitle: boolean;
  category: string;
  agency: string;
  notes: string;
  spot: string;
  areaHa: number | null;
  /** the satellite check goes into the file too */
  withCheck: boolean;
  /** the satellite check the marked spot belongs to */
  checkId: string | null;
  /** the words a field report put into the note; what stands before them was typed */
  reportNote: string;
}

/** A visit to a spot of a check sheet that is being written down. */
export interface VisitDraft {
  code: string;
  spot: FieldSpot | null;
  outcome: string;
  /** empty: today */
  day: string;
  note: string;
}

interface Desk {
  /** the account the typed text belongs to */
  owner: string | null;
  /** the login ran out while that person was working */
  ended: boolean;
  part: DeskPart;
  /** cases of every place, or only of the open one */
  everywhere: boolean;
  step: CaseStep | null;
  /** only the cases of this agency or district; empty for all */
  agency: string;
  district: string;
  openCase: string | null;
  newCase: NewCaseDraft | null;
  visit: VisitDraft;
  drafts: Record<string, CaseDraft>;
}

export const NO_VISIT: VisitDraft = { code: '', spot: null, outcome: '', day: '', note: '' };

const EMPTY: Desk = { owner: null, ended: false, part: 'cases', everywhere: true, step: null, agency: '', district: '', openCase: null, newCase: null, visit: NO_VISIT, drafts: {} };

/** A list that shows all cases, so that the one that is opened is surely in it. */
export const ALL_CASES = { step: null, agency: '', district: '' } as const;

/**
 * What lies on the desk. It is kept outside the screen, so that a look at the map or a login that has run out does not
 * lose a half-written note. It stays in the memory of this page only, and is emptied when somebody logs out.
 */
let desk = EMPTY;
const listeners = new Set<() => void>();

export function changeDesk(change: Partial<Desk> | ((now: Desk) => Partial<Desk>)) {
  desk = { ...desk, ...(typeof change === 'function' ? change(desk) : change) };
  listeners.forEach((tell) => tell());
}

export const useDesk = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => desk,
  );

/** Called with whoever is logged in. Another person never sees what was typed before. */
export function seenAtDesk(userId: string | null) {
  if (userId) {
    if (desk.owner !== userId) changeDesk({ ...EMPTY, owner: userId });
    else if (desk.ended) changeDesk({ ended: false });
  } else if (desk.owner && !desk.ended) changeDesk({ ended: true });
}

export const clearDesk = () => changeDesk(EMPTY);

export const draftOf = (caseId: string): CaseDraft => desk.drafts[caseId] ?? { note: '' };

export const writeDraft = (caseId: string, draft: CaseDraft | null) =>
  changeDesk(({ drafts: { [caseId]: _, ...others } }) => ({ drafts: draft ? { ...others, [caseId]: draft } : others }));
