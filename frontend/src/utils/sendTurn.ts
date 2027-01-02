/** After this many failures of the server on one report it is no longer chance: a person has to decide. */
const MOST_TRIES = 6;

/**
 * What to do after a report could not be sent. 'stop': nothing gets through now, so the others wait too. 'later': this
 * one is tried again in the next round, and the others go on. 'problem': it is shown to the person who wrote it.
 */
export function afterFailure(error: unknown, triesBefore = 0): 'stop' | 'later' | 'problem' {
  const { code, status } = error as { code?: unknown; status?: unknown };
  if (typeof status !== 'number') return 'stop'; // no answer of the server at all
  // too slow is not offline: a large photo must not hold up the reports behind it
  const slow = code === 'timeout' || status === 408;
  if (!slow && (status === 0 || status === 429 || (status >= 502 && status <= 504))) return 'stop';
  return (slow || status >= 500) && triesBefore + 1 < MOST_TRIES ? 'later' : 'problem';
}
