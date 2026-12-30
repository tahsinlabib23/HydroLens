import { say } from '../../../i18n/localise';
import { markOf } from '../layerCatalog';
import type { SpotKind } from './spotRows.ts';

/** The mark of each direction of change, as on the map. */
export const LOSS_AND_GAIN = { loss: markOf('water-loss'), gain: markOf('new-water') } as const;

export const kindName = (kind: SpotKind): string =>
  kind === 'loss' ? say('Water became land', 'পানি থেকে মাটি') : say('Land became water', 'মাটি থেকে পানি');
