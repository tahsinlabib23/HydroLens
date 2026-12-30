import { say } from '../../i18n/localise';

export interface MapName {
  id: string;
  text: string;
  /** the spot the name is centred on */
  lat: number;
  lon: number;
  kind: 'water' | 'mountains';
  /** shown only when the camera is this close (in globe radii) */
  within?: number;
}

/** Names that explain the picture: where the water comes from and where it goes. */
export const mapNames = (): MapName[] => [
  { id: 'himalaya', text: say('Himalaya', 'হিমালয়'), lat: 29.3, lon: 83.2, kind: 'mountains' },
  { id: 'brahmaputra', text: say('Brahmaputra', 'ব্রহ্মপুত্র'), lat: 26.0, lon: 94.3, kind: 'water' },
  { id: 'ganges', text: say('Ganges', 'গঙ্গা'), lat: 24.55, lon: 85.2, kind: 'water' },
  { id: 'bay', text: say('Bay of Bengal', 'বঙ্গোপসাগর'), lat: 20.95, lon: 88.2, kind: 'water' },
  { id: 'teesta', text: say('Teesta', 'তিস্তা'), lat: 26.75, lon: 88.1, kind: 'water', within: 0.36 },
  { id: 'meghna', text: say('Meghna', 'মেঘনা'), lat: 24.35, lon: 91.6, kind: 'water', within: 0.36 },
];
