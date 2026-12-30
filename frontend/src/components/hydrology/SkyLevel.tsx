import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { useRemote } from '../../state/useRemote';
import { SourceLine } from '../ui/Data';
import { WhenReady } from '../ui/Notes';
import { Level } from './Level';
import { More } from './More';
import { FloodLinks } from './sky/FloodLinks';
import { ForecastSky } from './sky/ForecastSky';
import { readForecast, wettestDay } from './sky/forecast';
import { OtherRain } from './sky/OtherRain';
import { RainSoFar } from './sky/RainSoFar';
import { longTime, rainAmount, weekday } from './words';

/** The top of the cut: what the sky holds for the next days, and what has already come down. */
export function SkyLevel() {
  const { activeRegionId } = useWorkspace();
  const weather = useRemote<any>(activeRegionId && `weather ${activeRegionId}`, () => api.getWeather(activeRegionId!));
  return (
    <Level id="sky" title={say('Rain and weather', 'বৃষ্টি ও আবহাওয়া')} lead={say('What the sky may bring in the next days, and the rain that has already come down.', 'সামনের দিনগুলোয় আকাশ কী আনতে পারে, আর কত বৃষ্টি পড়ে গেছে।')}>
      <WhenReady of={weather} waiting={say('Loading the forecast…', 'পূর্বাভাস আনা হচ্ছে…')}>
        {(data) => <Weather data={data} />}
      </WhenReady>
      {activeRegionId && (
        <>
          <div className="mt-16 sm:mt-20">
            <FloodLinks />
          </div>
          <div className="mt-16 border-t border-line pt-10 sm:mt-20">
            <RainSoFar key={activeRegionId} placeId={activeRegionId} />
          </div>
          <More key={`more ${activeRegionId}`} className="mt-14" title={say('More about rain: government gauges and NASA satellites', 'বৃষ্টি নিয়ে আরও: সরকারি মাপক ও NASA-র স্যাটেলাইট')} hint={say('Other measurements to compare with. The gauges take about 20 seconds.', 'মিলিয়ে দেখার জন্য অন্য মাপ। মাপকের তথ্য আসতে প্রায় ২০ সেকেন্ড লাগে।')}>
            <OtherRain placeId={activeRegionId} />
          </More>
        </>
      )}
    </Level>
  );
}

function Weather({ data }: { data: any }) {
  const forecast = readForecast(data.hourly, new Date());
  const now = data.current ?? {};
  // The server's own "next 24 hours" starts at midnight, so it is counted again from the present hour where that is possible.
  const next24 = forecast ? forecast.next24 : { mm: data.next_24h_precipitation_mm ?? null, chance: data.next_24h_max_precipitation_probability_percent ?? null };
  const wettest = forecast && wettestDay(forecast.days);
  const last = forecast?.days[forecast.days.length - 1];
  const known = forecast?.days.some((d) => d.mm !== null);

  const headline = !forecast
    ? next24.mm === null
      ? say('The forecast has no rain figures at the moment', 'পূর্বাভাসে এখন বৃষ্টির হিসাব নেই')
      : say(`About ${rainAmount(next24.mm)} mm of rain may fall in the next 24 hours`, `আগামী ২৪ ঘণ্টায় প্রায় ${rainAmount(next24.mm)} মিমি বৃষ্টি হতে পারে`)
    : !known
      ? say('The forecast has no rain figures at the moment', 'পূর্বাভাসে এখন বৃষ্টির হিসাব নেই')
      : wettest
        ? wettest === forecast.days[0]
          ? say(`Most rain is expected today: about ${rainAmount(wettest.mm!)} mm`, `সবচেয়ে বেশি বৃষ্টি হতে পারে আজ: প্রায় ${rainAmount(wettest.mm!)} মিমি`)
          : say(`Most rain is expected on ${weekday(wettest.date)}: about ${rainAmount(wettest.mm!)} mm`, `সবচেয়ে বেশি বৃষ্টি হতে পারে ${weekday(wettest.date)}: প্রায় ${rainAmount(wettest.mm!)} মিমি`)
        : say(`Hardly any rain is expected up to ${weekday(last!.date)}`, `${weekday(last!.date)} পর্যন্ত বৃষ্টি প্রায় হবে না`);

  const readings = [
    now.temperature_2m != null && { name: say('Now', 'এখন'), value: `${Math.round(now.temperature_2m)} °C` },
    now.relative_humidity_2m != null && { name: say('Humidity', 'বাতাসে আর্দ্রতা'), value: `${Math.round(now.relative_humidity_2m)}%` },
    next24.mm !== null && {
      name: say('Rain in the next 24 hours', 'আগামী ২৪ ঘণ্টায় বৃষ্টি'),
      value: `${next24.mm.toFixed(1)} mm`,
      note: next24.chance === null ? null : say(`chance ${Math.round(next24.chance)}%`, `সম্ভাবনা ${Math.round(next24.chance)}%`),
    },
  ].filter(Boolean) as Array<{ name: string; value: string; note?: string | null }>;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <p className="max-w-[17em] text-balance text-[clamp(22px,2.3vw,30px)] font-bold leading-[1.22] tracking-[-0.015em] text-foam">{headline}</p>
        <dl className="flex flex-wrap gap-x-9 gap-y-4">
          {readings.map((r) => (
            <div key={r.name}>
              <dt className="text-xs text-mist">{r.name}</dt>
              <dd className="tabular mt-0.5 text-xl font-bold text-foam">
                {r.value}
                {r.note && <span className="ml-2 text-xs font-semibold text-mist">{r.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {forecast && (
        <div className="mt-9">
          <ForecastSky forecast={forecast} />
        </div>
      )}
      <SourceLine
        className="mt-3"
        source={forecast ? 'Open-Meteo' : say('MET Norway (backup forecast, next 24 hours only)', 'MET Norway (বিকল্প পূর্বাভাস, শুধু ২৪ ঘণ্টা)')}
        href={forecast ? 'https://open-meteo.com/' : 'https://www.met.no/en'}
        dates={say(`fetched ${longTime(data.retrieved_at)}, Bangladesh time`, `আনা হয়েছে ${longTime(data.retrieved_at)}, বাংলাদেশ সময়`)}
        limits={
          say(
              'This is calculated by a weather model for a wide area. Showers often fall a few kilometres away or some hours earlier or later, and the last days are less sure than the first. It is not an official flood or safety warning.',
              'এটি আবহাওয়ার মডেল দিয়ে বড় এলাকার জন্য হিসাব করা। বৃষ্টি অনেক সময় কয়েক কিলোমিটার দূরে বা কয়েক ঘণ্টা আগে-পরে হয়, আর শেষের দিনগুলো প্রথমগুলোর চেয়ে কম নিশ্চিত। এটি সরকারি বন্যা বা নিরাপত্তা সতর্কবার্তা নয়।',
            )
        }
      />
      {data.cache_state === 'stale' && <p className="mt-2 text-sm font-semibold text-place-text">{say('The weather service does not answer at the moment. This is an older forecast.', 'আবহাওয়া সেবাটি এখন সাড়া দিচ্ছে না। এটি আগের পূর্বাভাস।')}</p>}
    </div>
  );
}
