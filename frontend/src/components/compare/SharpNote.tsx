import { Download, RotateCw } from 'lucide-react';
import { say } from '../../i18n/localise';
import type { Pictures } from './usePictures';
import { megabytes } from './words';

/** How far the sharp picture has come, the question before a large download, and what to do when it fails. */
export function SharpNote({ pictures }: { pictures: Pictures }) {
  const { sharp, kind, shown, photos, loadSharp, retrySharp, retryPhotos, photoLost } = pictures;
  const slab = 'glass pointer-events-auto rounded-[14px] px-4 py-2.5 text-[13px] leading-snug text-foam shadow-dock';

  if (kind === 'photo') {
    if (photos === 'loading')
      return (
        <p role="status" className={slab}>
          {say('Fetching the photos of both dates…', 'দুই তারিখের ছবি আনা হচ্ছে…')}{' '}
          {shown !== 'photo' && <span className="text-mist">{say('Until then the sharp picture stays.', 'ততক্ষণ স্পষ্ট ছবিটি থাকছে।')}</span>}
        </p>
      );
    if (photos === 'failed')
      return (
        <div role="alert" className={`${slab} flex items-center gap-3`}>
          <span>{say('The photos could not be fetched from the satellite archive.', 'স্যাটেলাইটের ভান্ডার থেকে ছবি আনা যায়নি।')}</span>
          <Again onClick={retryPhotos} />
        </div>
      );
    if (photoLost)
      return (
        <div role="alert" className={`${slab} flex items-center gap-3`}>
          <span>{say('One of the two photos did not arrive.', 'দুটি ছবির একটি আসেনি।')}</span>
          <Again onClick={retryPhotos} />
        </div>
      );
    return null;
  }
  const loading = sharp.state === 'loading' ? sharp : null;
  if (loading || sharp.state === 'painting') {
    const share = !loading ? 100 : loading.total ? (loading.bytes / loading.total) * 100 : 0;
    const count = loading?.total ? ` ${say(`${megabytes(loading.bytes)} of ${megabytes(loading.total)} MB`, `${megabytes(loading.total)} এমবির মধ্যে ${megabytes(loading.bytes)}`)}` : '';
    return (
      <div className={`${slab} w-[272px]`}>
        <p className="flex justify-between gap-3">
          <span className="font-semibold">{sharp.state === 'painting' ? say('Drawing the picture…', 'ছবি আঁকা হচ্ছে…') : say('Sharp picture on its way', 'স্পষ্ট ছবি আসছে')}</span>
          <span className="tabular shrink-0 text-mist">{count}</span>
        </p>
        <div
          role="progressbar"
          aria-label={say('Loading the sharp picture', 'স্পষ্ট ছবি আনা হচ্ছে')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share)}
          className="mt-2 h-1 overflow-hidden rounded-full bg-white/20"
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${share}%` }} />
        </div>
        {shown === 'photo' && photos === 'ready' && <p className="mt-1.5 text-xs text-mist">{say('Until then: a small preview, less sharp.', 'ততক্ষণ ছোট একটি ছবি, কম স্পষ্ট।')}</p>}
      </div>
    );
  }
  if (sharp.state === 'ask')
    return (
      <div className="flex flex-col items-center gap-2">
        {photos === 'loading' && (
          <p role="status" className="glass rounded-full px-3 py-1 text-2xs text-foam">
            {say('Fetching a small photo first…', 'আগে একটি ছোট ছবি আনা হচ্ছে…')}
          </p>
        )}
        {photos === 'failed' && (
          <p role="status" className="glass rounded-full px-3 py-1 text-2xs text-foam">
            {say('The small photo could not be fetched.', 'ছোট ছবিটি আনা যায়নি।')}
          </p>
        )}
        <button type="button" onClick={loadSharp} className="btn btn-primary pointer-events-auto !min-h-[44px] shadow-dock">
          <Download className="h-4 w-4" aria-hidden="true" />
          {sharp.bytes
            ? say(`Load the sharp picture (${megabytes(sharp.bytes)} MB)`, `স্পষ্ট ছবি আনুন (${megabytes(sharp.bytes)} এমবি)`)
            : say('Load the sharp picture', 'স্পষ্ট ছবি আনুন')}
        </button>
      </div>
    );
  if (sharp.state === 'error')
    return (
      <div role="alert" className={`${slab} flex max-w-[420px] items-center gap-3`}>
        <span>
          {sharp.why === 'missing'
            ? say('The server no longer has the sharp picture of this check.', 'এই পর্যবেক্ষণের স্পষ্ট ছবি সার্ভারে আর নেই।')
            : sharp.why === 'unreadable'
              ? say('This browser could not read the sharp picture.', 'এই ব্রাউজার স্পষ্ট ছবিটি পড়তে পারেনি।')
              : say('The sharp picture did not arrive. Check the connection.', 'স্পষ্ট ছবি আসেনি। সংযোগ দেখে নিন।')}{' '}
          {photos === 'ready' && say('You see a small preview, less sharp.', 'এখন ছোট একটি ছবি দেখছেন, কম স্পষ্ট।')}
        </span>
        {sharp.why !== 'missing' && <Again onClick={retrySharp} />}
      </div>
    );
  return null;
}

function Again({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="btn btn-sm btn-quiet shrink-0">
      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
      {say('Try again', 'আবার চেষ্টা করুন')}
    </button>
  );
}
