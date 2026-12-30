import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';

export type LoadState = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export interface Remote<T> {
  data: T | null;
  /** 'missing': the server answered that it does not have this data. 'error': the question itself failed. */
  state: LoadState;
  message: string | null;
  /** The key this data was asked for: another one than now while a group keeps its old data. */
  of: string | null;
  /** Ask again; the data on screen stays until the new answer arrives. */
  reload: () => void;
}

interface Held<T> {
  key: string | null;
  group: string | null;
  data: T | null;
  of: string | null;
  state: LoadState;
  message: string | null;
}

const NOTHING = { key: null, group: null, data: null, of: null, state: 'idle' as const, message: null };

/**
 * Data that belongs to `key` (a place, a satellite check). A new key empties the old data at once, and an answer that
 * arrives after the key has changed is ignored, so one place's numbers never appear under another place's name.
 *
 * `group`: while the key changes inside one group, the old data stays until the new answer arrives. Used for the saved
 * checks of one place, so that moving along the timeline does not blink.
 */
export function useRemote<T>(key: string | null, load: () => Promise<T>, group: string | null = null): Remote<T> {
  const [held, setHeld] = useState<Held<T>>(NOTHING);
  const [turn, setTurn] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) {
      setHeld(NOTHING);
      return;
    }
    let current = true;
    setHeld((now) => {
      const keep = now.key === key || (group !== null && now.group === group);
      return { key, group, data: keep ? now.data : null, of: keep ? now.of : null, state: 'loading', message: null };
    });
    loadRef.current().then(
      (data) => current && setHeld({ key, group, data, of: key, state: 'ready', message: null }),
      (error: unknown) => {
        if (!current) return;
        const missing = error instanceof ApiError && (error.status === 404 || error.status === 503);
        setHeld({ key, group, data: null, of: null, state: missing ? 'missing' : 'error', message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [key, group, turn]);

  const reload = useCallback(() => setTurn((n) => n + 1), []);
  // between a new key and its effect there is one drawing: it must not show the old key's data
  const mine = held.key === key || (group !== null && held.group === group && key !== null);
  if (!mine) return { data: null, of: null, state: key === null ? 'idle' : 'loading', message: null, reload };
  return { data: held.data, of: held.of, state: held.state, message: held.message, reload };
}
