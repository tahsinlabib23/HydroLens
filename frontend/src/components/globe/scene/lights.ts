import type { GlobePlace } from '../globePlaces.ts';
import { direction, type Vec3 } from './view.ts';

/** Heights in globe radii: 0.012 is about 75 km, tall enough to be seen from far away. */
const LOWEST = 0.012;
const TALLEST = 0.05;
const GROW_SECONDS = 1.1;
const APART_SECONDS = 0.07;
const FLOATS = 6;

/** Height by the number of saved checks. While the number is unknown all lights are equally high. */
export function lightHeight(checks: number | null, most: number): number {
  if (checks === null || most < 1) return (LOWEST + TALLEST) / 2;
  // the root keeps one check visible next to a place with a hundred
  return LOWEST + (TALLEST - LOWEST) * Math.sqrt(checks / Math.max(most, 3));
}

interface Light {
  place: GlobePlace;
  spot: Vec3;
  height: number;
  bright: number;
  lit: number;
  born: number;
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/** The lights of the places: their numbers move softly to what the page asks for. */
export class Lights {
  list: Light[];
  numbers: Float32Array;

  constructor() {
    this.list = [];
    this.numbers = new Float32Array(0);
  }

  show(places: GlobePlace[], now: number) {
    const known = new Map(this.list.map((light) => [light.place.id, light]));
    this.list = places.map((place, i) => {
      const before = known.get(place.id);
      if (before) return { ...before, place, spot: direction(place.lat, place.lon) };
      return { place, spot: direction(place.lat, place.lon), height: 0, bright: place.open ? 1 : 0, lit: 0, born: now + i * APART_SECONDS };
    });
    if (this.numbers.length !== this.list.length * FLOATS) this.numbers = new Float32Array(this.list.length * FLOATS);
  }

  /** `step`: seconds since the last picture; Infinity goes to the end at once. */
  move(now: number, step: number, litId: string | null) {
    const most = Math.max(0, ...this.list.map((light) => light.place.checks ?? 0));
    const near = 1 - Math.exp(-step * 9);
    this.list.forEach((light, i) => {
      const lit = light.place.id === litId ? 1 : 0;
      const grown = step === Infinity ? 1 : ease((now - light.born) / GROW_SECONDS);
      const height = lightHeight(light.place.checks, most) * (1 + lit * 0.18);
      light.height += (height - light.height) * near;
      light.bright += ((light.place.open || lit ? 1 : 0) - light.bright) * near;
      light.lit += (lit - light.lit) * near;
      this.numbers.set([...light.spot, light.height * grown, light.bright * grown, light.lit], i * FLOATS);
    });
  }

  heightOf(index: number) {
    return this.numbers[index * FLOATS + 3] ?? 0;
  }
}
