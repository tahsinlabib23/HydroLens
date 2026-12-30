import { useId } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';

/** The open place, and a list to change it, for screens that are pages rather than maps. */
export function PlaceSelect({ className = '' }: { className?: string }) {
  const { placeOptions, activeRegionId, selectPlace } = useWorkspace();
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-mist">
        {say('Place', 'এলাকা')}
      </label>
      <select id={id} value={activeRegionId || ''} onChange={(e) => selectPlace(e.target.value)} className="control !rounded-full !bg-tide font-semibold sm:min-w-[280px]">
        {!activeRegionId && <option value="">{say('Loading places…', 'এলাকার তালিকা আনা হচ্ছে…')}</option>}
        {(['charlife', 'canalwatch'] as const).map((module) => (
          <optgroup key={module} label={module === 'charlife' ? say('CharLife: rivers and chars', 'চরলাইফ: নদী ও চর') : say('CanalWatch: canals and wetlands', 'ক্যানালওয়াচ: খাল ও জলাভূমি')}>
            {placeOptions
              .filter((o) => (o.region.module || 'charlife') === module)
              .map((o) => (
                <option key={o.region.id} value={o.region.id}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
