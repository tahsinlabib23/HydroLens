import { say } from '../../../i18n/localise.ts';
import { bdDateTime, longDate } from '../../../utils/format.ts';

/** One thing somebody has to look after. */
export interface HealthRow {
  id: string;
  name: string;
  /** null: a plain fact, neither good nor bad */
  well: boolean | null;
  state: string;
  /** file names and other details for the technician */
  files?: string[];
}

const at = (iso: string) => `${longDate(iso)}, ${bdDateTime(iso).slice(11)}`;
const megabytes = (n: unknown) => (typeof n === 'number' ? say(`${n} MB`, `${n} এমবি`) : '');

const fileState = (state: string) =>
  (({ ok: say('in place', 'আছে'), missing: say('missing', 'নেই'), damaged: say('damaged', 'নষ্ট') }) as Record<string, string>)[state] ?? state;

function refreshState(refresh: any): string {
  const { state, started, ended } = refresh;
  if (state === 'never_run') return say('Never run on this server', 'এই সার্ভারে কখনো চলেনি');
  if (state === 'running') return say(`Running since ${at(started)}`, `চলছে, শুরু ${at(started)}`);
  if (state === 'finished') return say(`Finished ${at(ended || started)}`, `শেষ হয়েছে ${at(ended || started)}`);
  return `${String(state).replaceAll('_', ' ')}${started ? `, ${at(started)}` : ''}`;
}

/** The server's health report (/api/v1/health/ops) as lines to read. `well` follows the server's own list of problems. */
export function healthRows(health: any): HealthRow[] {
  const problems: string[] = health.problems ?? [];
  const worried = (word: string) => problems.some((problem) => problem.includes(word));
  const failed = Object.entries((health.refresh?.steps ?? {}) as Record<string, any>).filter(([, step]) => step.status === 'failed');
  const models: any[] = health.models?.files ?? [];
  const notWell = models.filter((file) => file.state !== 'match');
  const map = (file: string, name: string): HealthRow => {
    const it = health.maps?.[file] ?? { state: 'missing' };
    const facts = [megabytes(it.size_mb), it.season ? say(`dry season ${it.season}`, `শুকনো মৌসুম ${it.season}`) : ''].filter(Boolean).join(', ');
    return { id: file, name, well: it.state === 'ok', state: [fileState(it.state), facts].filter(Boolean).join(', '), files: it.state === 'ok' ? undefined : [file] };
  };
  return [
    { id: 'refresh', name: say('Weekly update of the data', 'তথ্যের সাপ্তাহিক হালনাগাদ'), well: !worried('refresh') && !worried('Refresh'), state: refreshState(health.refresh ?? { state: 'never_run' }), files: failed.length ? failed.map(([step]) => step) : undefined },
    map('bangladesh.pmtiles', say('Map of Bangladesh', 'বাংলাদেশের মানচিত্র')),
    map('rivers.pmtiles', say('River map', 'নদীর মানচিত্র')),
    {
      id: 'models',
      name: say('AI model files', 'এআই মডেলের ফাইল'),
      well: !!health.models?.manifest && !notWell.length,
      state: !health.models?.manifest
        ? say('The list of models is missing', 'মডেলের তালিকা নেই')
        : notWell.length
          ? say(`${models.length - notWell.length} of ${models.length} in place`, `${models.length}টির মধ্যে ${models.length - notWell.length}টি আছে`)
          : say(`All ${models.length} in place`, `${models.length}টিই আছে`),
      files: notWell.length ? notWell.map((file) => `${file.file}: ${file.state}`) : undefined,
    },
    {
      id: 'backup',
      name: say('Copy of the database', 'ডেটাবেসের কপি'),
      well: !worried('backup'),
      state: health.backup ? [at(health.backup.at), megabytes(health.backup.size_mb)].filter(Boolean).join(', ') : say('None made yet', 'এখনো করা হয়নি'),
    },
  ];
}

const BACKENDS: Record<string, [string, string]> = {
  sqlite_local: ['One file on this server (SQLite)', 'এই সার্ভারের একটি ফাইল (SQLite)'],
  local_filesystem: ['Folders on this server', 'এই সার্ভারের ফোল্ডার'],
};
const backend = (name?: string) => (name ? (BACKENDS[name] ? say(...BACKENDS[name]) : name.replaceAll('_', ' ')) : '—');

/** What every official may see about the server, from the overview. */
export function setupRows(overview: any): HealthRow[] {
  const land = overview.gov_connectors?.dlrs_cadastral;
  const layers = land?.authoritative_layers ?? 0;
  return [
    {
      id: 'land',
      name: say('Official land records (mouza maps)', 'সরকারি জমির নকশা (মৌজা)'),
      well: null,
      state: layers ? say(`${layers} added`, `${layers}টি যোগ করা হয়েছে`) : say('None added yet, so no plot can be named', 'এখনো যোগ করা হয়নি, তাই কোন দাগ তা বলা যায় না'),
    },
    { id: 'database', name: say('Database', 'ডেটাবেস'), well: null, state: backend(overview.infrastructure?.database_backend) },
    { id: 'storage', name: say('Pictures and files', 'ছবি ও ফাইল'), well: null, state: backend(overview.infrastructure?.object_storage_backend) },
  ];
}
