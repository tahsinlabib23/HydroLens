import { useState } from 'react';
import { Check, EyeOff, Hourglass } from 'lucide-react';
import { say } from '../../../i18n/localise';

const LOOK = {
  field_verified: { icon: Check, tone: 'text-leaf', words: () => say('Checked by an official', 'কর্মকর্তা দেখেছেন') },
  pending_review: { icon: Hourglass, tone: 'text-place-text', words: () => say('Waiting for an official', 'কর্মকর্তার দেখার অপেক্ষায়') },
  not_verified: { icon: EyeOff, tone: 'text-mist', words: () => say('Hidden from the public', 'সবার কাছ থেকে লুকানো') },
  duplicate: { icon: EyeOff, tone: 'text-mist', words: () => say('Reported before, hidden', 'আগেই জানানো হয়েছে, লুকানো') },
};

export function ReviewState({ status }: { status: string }) {
  const { icon: Icon, tone, words } = LOOK[status as keyof typeof LOOK] || LOOK.pending_review;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-semibold ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {words()}
    </span>
  );
}

/** For officials: say that a record is right, or take it out of public view. `onSet` waits for the server. */
export function ReviewButtons({ status, about, onSet }: { status: string; about: string; onSet: (status: string) => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const set = async (next: string) => {
    setBusy(true);
    setTrouble(null);
    try {
      await onSet(next);
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={say(`Check: ${about}`, `যাচাই: ${about}`)}>
        {status !== 'field_verified' && (
          <button type="button" disabled={busy} onClick={() => void set('field_verified')} className="btn btn-sm btn-light !min-h-[40px]">
            <Check className="h-4 w-4" aria-hidden="true" />
            {say('Mark as checked', 'যাচাই হয়েছে')}
          </button>
        )}
        {status !== 'not_verified' && (
          <button type="button" disabled={busy} onClick={() => void set('not_verified')} className="btn btn-sm btn-quiet !min-h-[40px]">
            <EyeOff className="h-4 w-4" aria-hidden="true" />
            {say('Hide from the public', 'সবার কাছ থেকে লুকান')}
          </button>
        )}
      </div>
      {trouble && (
        <p role="alert" className="mt-2 text-[13px] text-loss-text">
          {trouble}
        </p>
      )}
    </div>
  );
}
