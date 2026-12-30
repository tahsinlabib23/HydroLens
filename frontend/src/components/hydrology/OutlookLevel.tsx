import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { Level } from './Level';
import { BankCuts } from './outlook/BankCuts';
import { BankTool } from './outlook/BankTool';
import { CanalOutlook } from './outlook/CanalOutlook';
import { PondLoss } from './outlook/PondLoss';
import { Scorecard } from './outlook/Scorecard';

/** Tomorrow: what the river, or the canals and ponds, may do. Always as ranges and signs, never as facts. */
export function OutlookLevel() {
  const { activeRegionId, activeModule } = useWorkspace();
  const river = activeModule === 'charlife';
  return (
    <Level
      id="outlook"
      title={say('What may move next', 'সামনে কী সরতে পারে')}
      lead={
        river
          ? say('Nobody can say exactly where a bank will break. These tools show where it has moved, and within what range it may move.', 'তীর ঠিক কোথায় ভাঙবে, কেউ বলতে পারে না। এখানে দেখুন তীর কোথায় সরেছে, আর কতটা সীমার মধ্যে সরতে পারে।')
          : say('Which canals and ponds have lost water, and where more may be lost in the next 12 months. Signs to check on the ground, not proof.', 'কোন খাল ও পুকুর পানি হারিয়েছে, আর আগামী ১২ মাসে কোথায় আরও কমতে পারে। এগুলো মাঠে যাচাইয়ের লক্ষণ, প্রমাণ নয়।')
      }
    >
      {activeRegionId && (
        <div key={activeRegionId} className="space-y-16 sm:space-y-20">
          {river ? (
            <>
              <BankTool />
              <div className="border-t border-line pt-10">
                <BankCuts placeId={activeRegionId} />
              </div>
            </>
          ) : (
            <>
              <CanalOutlook placeId={activeRegionId} />
              <PondLoss placeId={activeRegionId} />
            </>
          )}
          <Scorecard module={activeModule} />
          <p className="!mt-10 text-sm leading-relaxed text-haze">
            {river
              ? say('The outlook for canals and ponds is under CanalWatch: choose a canal place above.', 'খাল ও পুকুরের ধারণা CanalWatch অংশে: উপরে একটি খাল এলাকা বাছুন।')
              : say('Riverbank forecasts are under CharLife: choose a river place above.', 'নদীতীরের পূর্বাভাস CharLife অংশে: উপরে একটি নদী এলাকা বাছুন।')}
          </p>
        </div>
      )}
    </Level>
  );
}
