import { GroundLevel } from '../components/hydrology/GroundLevel';
import { MemoryLevel } from '../components/hydrology/MemoryLevel';
import { OutlookLevel } from '../components/hydrology/OutlookLevel';
import { SkyLevel } from '../components/hydrology/SkyLevel';
import { StaffGauge } from '../components/hydrology/StaffGauge';
import { SurfaceLevel } from '../components/hydrology/SurfaceLevel';
import { Guard } from '../components/shell/Guard';
import { StageHeader } from '../components/shell/StageHeader';
import { say } from '../i18n/localise';

/** Water, land and rain: one tall cut through the place, from the clouds down to what the river may do next. */
export default function HydrologyStage() {
  const levels = [
    { name: 'sky', part: <SkyLevel /> },
    { name: 'surface', part: <SurfaceLevel /> },
    { name: 'ground', part: <GroundLevel /> },
    { name: 'memory', part: <MemoryLevel /> },
    { name: 'outlook', part: <OutlookLevel /> },
  ];
  return (
    <>
      <StageHeader
        title={say('Water, land and rain', 'পানি, মাটি ও বৃষ্টি')}
        intro={say('A cut through this place, from the clouds down to the river bed. Read it from top to bottom, or press a level on the staff gauge.', 'মেঘ থেকে নদীর তলা পর্যন্ত এই এলাকার এক কাটা ছবি। উপর থেকে নিচে পড়ুন, অথবা পানিমাপক স্কেলের কোনো স্তরে চাপ দিন।')}
      />
      <div className="relative mt-14 sm:mt-20">
        <StaffGauge />
        {levels.map(({ name, part }) => (
          <Guard key={name} name={name}>
            {part}
          </Guard>
        ))}
      </div>
    </>
  );
}
