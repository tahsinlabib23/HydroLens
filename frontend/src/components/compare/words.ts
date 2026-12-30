import { say } from '../../i18n/localise';
import { longDate } from '../../utils/format';
import type { PictureKind, Pictures } from './usePictures';
import { isRadar, type Scene } from './scenePhotos';
import type { AnalysisSummary } from '../../types/canalwatch';

/** "Sentinel-2", also where the server only knows the collection or writes the name in small letters. */
export function satelliteOf(scene?: Scene | null): string {
  const collection = scene?.collection ?? '';
  if (collection.startsWith('sentinel-2')) return 'Sentinel-2';
  if (collection.startsWith('sentinel-1')) return say('Sentinel-1 radar', 'Sentinel-1 রাডার');
  if (collection.startsWith('landsat')) return 'Landsat';
  return scene?.platform ?? '';
}

/** Whether this is a check of optical pictures in which radar filled the parts under cloud. */
export const radarFilled = (check?: AnalysisSummary | null) => check?.fusion?.used_sar === true && !isRadar(check.before);

export const dayOf = (scene: Scene | null | undefined) => longDate(scene?.datetime);

export const kindName = (kind: PictureKind, radarOnly: boolean): string =>
  ({
    water: () => say('Water', 'পানি'),
    radar: () => say('Radar', 'রাডার'),
    both: () => say('Both', 'দুটিই'),
    photo: () => (radarOnly ? say('Preview', 'ছোট ছবি') : say('Photo', 'ছবি')),
  })[kind]();

/** What the picture is and how fine it is, in two short sentences. */
export function aboutPicture(shown: PictureKind, sides: Pictures['sides'], metres: number | null): string {
  const dot = metres ? Math.round(metres / (metres > 50 ? 10 : 1)) * (metres > 50 ? 10 : 1) : null;
  const fine = dot ? say(`${dot} m per dot.`, `প্রতি বিন্দু ${dot} মিটার।`) : '';
  if (shown === 'water') return `${say("Water picture, made from the satellite's water index.", 'পানির ছবি, স্যাটেলাইটের পানির সূচক থেকে তৈরি।')} ${fine}`;
  if (shown === 'radar')
    return `${say('Radar picture. Radar sees through cloud and at night. Calm water is dark.', 'রাডারের ছবি। রাডার মেঘের ভেতর দিয়ে ও রাতেও দেখে। শান্ত পানি গাঢ় দেখায়।')} ${fine}`;
  if (shown === 'both')
    return `${say('The later date seen in two ways: water picture on the left, radar on the right. Radar sees through cloud.', 'পরের তারিখ দুইভাবে দেখা: বাঁয়ে পানির ছবি, ডানে রাডার। রাডার মেঘের ভেতর দিয়ে দেখে।')} ${fine}`;
  if (isRadar(sides?.before))
    return `${say('Small radar preview: blue is open water, green is plants, orange is buildings or embankments.', 'ছোট রাডার ছবি: নীল মানে খোলা পানি, সবুজ মানে গাছপালা, কমলা মানে ভবন বা বাঁধ।')} ${fine}`;
  return `${say('Photo of the whole satellite scene, in true colours.', 'পুরো স্যাটেলাইট দৃশ্যের ছবি, আসল রঙে।')} ${dot ? say(`Low detail: about ${dot} m per dot.`, `কম স্পষ্ট: প্রতি বিন্দু প্রায় ${dot} মিটার।`) : ''}`;
}

export const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));
