import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImageUp, Trash2 } from 'lucide-react';
import { useMedia } from '../../../hooks/useMedia';
import { say } from '../../../i18n/localise';
import { Waiting } from '../../ui/Notes';
import { preparePhoto, type PhotoTrouble } from './preparePhoto';
import { setPending, setPhoto } from './reportStore';

/** Shows a file the reporter picked; the address is given back when it is no longer needed. */
export function usePicture(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
}

const sizeText = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

const troubleText = (trouble: PhotoTrouble) =>
  trouble === 'not-a-picture'
    ? say('This file cannot be opened as a picture. Choose a JPEG, PNG or WebP photo.', 'ফাইলটি ছবি হিসেবে খোলা যাচ্ছে না। JPEG, PNG বা WebP ছবি বেছে নিন।')
    : say('This photo is larger than 8 MB. Choose a smaller one.', 'ছবিটি ৮ এমবির চেয়ে বড়। ছোট একটি ছবি বেছে নিন।');

/** Camera or file. Used by step 1, and again when a photo did not get through. */
export function PhotoPicker({ photo }: { photo: File | null }) {
  const phone = useMedia('(pointer: coarse)');
  const picture = usePicture(photo);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<PhotoTrouble | null>(null);
  const latest = useRef(0);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so that the same file can be picked again
    if (!file) return;
    const turn = ++latest.current;
    setBusy(true);
    setPending({ photo: true });
    setTrouble(null);
    const ready = await preparePhoto(file);
    if (turn !== latest.current) return;
    setBusy(false);
    setPending({ photo: false });
    if (typeof ready === 'string') setTrouble(ready);
    else setPhoto(ready);
  };

  return (
    <div>
      {picture && photo && (
        <figure className="mb-3">
          <img src={picture} alt={say('The photo you chose', 'আপনার বেছে নেওয়া ছবি')} className="max-h-[230px] w-full rounded-xl bg-abyss object-contain" />
          <figcaption className="mt-2 flex items-center justify-between gap-3 text-xs text-mist">
            <span className="min-w-0 truncate">
              {photo.name} · {sizeText(photo.size)}
            </span>
            <button type="button" onClick={() => setPhoto(null)} className="btn btn-sm btn-quiet !min-h-[40px] shrink-0">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {say('Remove', 'বাদ দিন')}
            </button>
          </figcaption>
        </figure>
      )}
      {busy ? (
        <Waiting>{say('Opening the picture…', 'ছবি খোলা হচ্ছে…')}</Waiting>
      ) : (
        <div className="flex flex-wrap gap-2">
          {phone && (
            <button type="button" onClick={() => camera.current?.click()} className={`btn flex-1 whitespace-nowrap ${picture ? 'btn-quiet' : 'btn-light'}`}>
              <Camera className="h-[18px] w-[18px]" aria-hidden="true" />
              {picture ? say('Take another', 'আবার তুলুন') : say('Take a photo', 'ছবি তুলুন')}
            </button>
          )}
          <button type="button" onClick={() => files.current?.click()} className={`btn flex-1 whitespace-nowrap ${phone || picture ? 'btn-quiet' : 'btn-light'}`}>
            <ImageUp className="h-[18px] w-[18px]" aria-hidden="true" />
            {picture ? say('Choose another', 'অন্য ছবি নিন') : say('Choose a photo', 'ছবি বেছে নিন')}
          </button>
        </div>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={pick} className="hidden" tabIndex={-1} aria-label={say('Take a photo', 'ছবি তুলুন')} />
      <input ref={files} type="file" accept="image/*" onChange={pick} className="hidden" tabIndex={-1} aria-label={say('Choose a photo', 'ছবি বেছে নিন')} />
      {trouble && (
        <p role="alert" className="mt-2.5 text-[13px] font-semibold leading-snug text-loss-text">
          {troubleText(trouble)}
        </p>
      )}
    </div>
  );
}

export function PhotoStep({ photo }: { photo: File | null }) {
  return (
    <>
      <p className="mb-3 text-[13px] leading-relaxed text-mist">
        {say('Stay back from the edge: a bank can fall without warning. Show the water and something that will still be there next month, like a tree or a house.',
          'পাড়ের কিনার থেকে দূরে থাকুন: পাড় হঠাৎ ধসে যেতে পারে। ছবিতে পানি আর এমন কিছু রাখুন যা সামনের মাসেও থাকবে, যেমন গাছ বা ঘর।')}
      </p>
      <PhotoPicker photo={photo} />
    </>
  );
}
