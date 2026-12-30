import { say } from '../../i18n/localise';
import type { AblationEntry, ModelStatusResponse } from '../../types/canalwatch';
import { SERIES } from '../ui/chart';

/** How well the installed image model did against its first version. Shown only where the server has these tests. */
export function ModelScores({ status }: { status: ModelStatusResponse }) {
  const all = status.unet_ablation || [];
  const first = all[0];
  const now = all.find((e) => e.checkpoint === status.unet_checkpoint) || all[all.length - 1];
  if (!first || !now) return null;
  const versions = now.checkpoint === first.checkpoint ? [now] : [first, now];
  const rows: Array<{ name: string; about: string; of: (e: AblationEntry) => number | null | undefined }> = [
    { name: say('Test on new images', 'নতুন ছবিতে পরীক্ষা'), about: say('Overlap with a worldwide land map (mIoU). 100% would be a perfect match.', 'বিশ্বের ভূমির মানচিত্রের সাথে মিল (mIoU)। ১০০% মানে পুরো মিল।'), of: (e) => e.test_miou },
    { name: say('Practice score', 'অনুশীলনের স্কোর'), about: say('The same, on images used while it was learning.', 'একই হিসাব, শেখার সময়ের ছবিতে।'), of: (e) => e.val_miou },
    { name: say('Dots right in the test', 'পরীক্ষায় ঠিক চেনা বিন্দু'), about: say('Share of all picture dots with the right name.', 'ছবির যত বিন্দু ঠিক চেনা গেছে।'), of: (e) => e.test_pixel_accuracy },
    { name: say('Water covered by plants', 'গাছপালায় ঢাকা পানি'), about: say('Overlap for this one kind of ground, the hardest.', 'শুধু এই এক ধরনের মাটির মিল, যা সবচেয়ে কঠিন।'), of: (e) => e.per_class_iou?.vegetation_blockage },
  ];
  const gain = versions.length === 2 && now.test_miou != null && first.test_miou != null ? (now.test_miou - first.test_miou) * 100 : null;
  return (
    <div className="mt-12 border-t border-line pt-7">
      <h3 className="text-xl font-bold tracking-[-0.01em] text-foam">{say('How good is the image model?', 'ছবি-মডেলটি কতটা ভালো?')}</h3>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-place-text">
        {say('These scores are for land in general, not for filled canals. On 32 filled canal spots that people had checked by hand, this AI found none. For filling, use the marked spots and the pond results.', 'এই স্কোর সাধারণ ভূমির জন্য, খাল ভরাটের জন্য নয়। হাতে যাচাই করা ৩২টি ভরাট খালের জায়গার একটিও এই এআই ধরতে পারেনি। ভরাটের জন্য চিহ্নিত জায়গা ও পুকুরের ফল দেখুন।')}
      </p>
      <table className="mt-5 w-full max-w-4xl text-left text-sm">
        <thead className="text-xs text-haze">
          <tr>
            <th scope="col" className="w-[44%] py-2 font-semibold">{say('Score', 'স্কোর')}</th>
            {versions.map((v) => (
              <th key={v.checkpoint} scope="col" className="py-2 pl-5 font-semibold">
                <span className="text-foam">{v.version}</span>
                <span className="block font-normal">{v.checkpoint === status.unet_checkpoint ? say('in use', 'এখন চলছে') : say('first version', 'প্রথম সংস্করণ')}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows
            .filter((r) => versions.some((v) => r.of(v) != null))
            .map((r) => (
              <tr key={r.name} className="border-t border-hair align-top">
                <th scope="row" className="py-3 font-semibold text-foam">
                  {r.name}
                  <span className="mt-0.5 block text-xs font-normal leading-relaxed text-mist">{r.about}</span>
                </th>
                {versions.map((v) => {
                  const value = r.of(v);
                  const inUse = v.checkpoint === status.unet_checkpoint;
                  return (
                    <td key={v.checkpoint} className="tabular py-3 pl-5">
                      <span className="font-bold text-foam">{value == null ? '—' : `${(value * 100).toFixed(1)}%`}</span>
                      <span aria-hidden="true" className="mt-1.5 block h-2 rounded-r bg-white/[0.07]">
                        <span className="block h-full rounded-r" style={{ width: `${(value ?? 0) * 100}%`, background: inUse ? SERIES[0] : '#8fa5a3' }} />
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
        </tbody>
      </table>
      {gain !== null && gain > 0 && <p className="mt-3 text-sm text-mist">{say(`The version in use scores ${gain.toFixed(1)} points higher on new images than the first one.`, `নতুন ছবিতে এখনকার সংস্করণ প্রথমটির চেয়ে ${gain.toFixed(1)} পয়েন্ট বেশি পায়।`)}</p>}
      <p className="mt-2 text-xs text-haze">{say(`Model file: ${status.unet_checkpoint || '—'}. Reference: ESA WorldCover 2021.`, `মডেল ফাইল: ${status.unet_checkpoint || '—'}। তুলনার মানচিত্র: ESA WorldCover 2021।`)}</p>
    </div>
  );
}
