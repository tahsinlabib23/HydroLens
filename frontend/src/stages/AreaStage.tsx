import { useEffect, useRef, useState } from 'react';
import { api, type AreaPage } from '../api/client';
import { AreaList } from '../components/area/AreaList';
import { AreaReport } from '../components/area/AreaReport';
import { AreaSearch } from '../components/area/AreaSearch';
import { StageHeader } from '../components/shell/StageHeader';
import { Nothing, WhenReady } from '../components/ui/Notes';
import { say } from '../i18n/localise';
import { useRemote } from '../state/useRemote';
import { useWorkspace } from '../state/Workspace';

/** "How bad is it where I live?" for every union, upazila and district that has warnings. */
export default function AreaStage() {
  const { areaId, openArea, lang } = useWorkspace();
  // the answer to "where I am now" arrives whole, so it is not asked for again
  const [located, setLocated] = useState<AreaPage | null>(null);
  const near = located?.id === areaId ? located : null;
  const area = useRemote<AreaPage>(areaId, () => (near ? Promise.resolve(near) : api.getArea(areaId!)));
  const districts = useRemote('districts', api.getAreaDistricts);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (areaId) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [areaId]);

  const list = (
    <WhenReady of={districts} waiting={say('Loading the districts…', 'জেলার তালিকা আনা হচ্ছে…')}>
      {(rows) =>
        rows.length ? (
          <section>
            <h2 className="border-b border-line pb-2 text-sm font-bold text-foam">{say('Districts with warnings', 'যেসব জেলায় সতর্কতা আছে')}</h2>
            <AreaList rows={rows} onOpen={openArea} columns={!areaId} />
          </section>
        ) : (
          <Nothing title={say('No warnings have been worked out on this server yet.', 'এই সার্ভারে এখনো কোনো সতর্কতা হিসাব করা হয়নি।')} />
        )
      }
    </WhenReady>
  );

  return (
    <>
      <StageHeader place={false} title={say('Find my area', 'আমার এলাকা')} intro={say('Is the river coming closer, or are ponds being filled, where you live?', 'আপনার এলাকায় কি নদী এগিয়ে আসছে, বা পুকুর ভরাট হচ্ছে?')} />
      <div className="relative mx-auto grid max-w-[1240px] gap-x-14 gap-y-12 px-5 pt-2 sm:px-8 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div>
          <AreaSearch
            areaId={areaId}
            onOpen={openArea}
            onLocated={(answer) => {
              setLocated(answer);
              openArea(answer.id);
            }}
          />
          <p className="mt-8 text-sm text-mist">
            {say('Slow internet or an old phone?', 'ইন্টারনেট ধীর বা ফোন পুরোনো?')}{' '}
            <a href={`/lite?lang=${lang}${areaId ? `&area=${encodeURIComponent(areaId)}` : ''}`} className="btn-text">
              {say('Open the light version', 'হালকা সংস্করণ খুলুন')}
            </a>
          </p>
        </div>
        <div ref={top} className="min-w-0 scroll-mt-4">
          {areaId ? (
            <WhenReady of={area} waiting={say('Looking…', 'খোঁজা হচ্ছে…')}>
              {(data) => (
                <>
                  <AreaReport key={data.id} area={data} near={near !== null} onOpen={openArea} />
                  <details className="mt-12">
                    <summary className="min-h-[44px] cursor-pointer text-sm font-semibold text-accent-text">{say('Another district', 'অন্য জেলা')}</summary>
                    <div className="mt-3">{list}</div>
                  </details>
                </>
              )}
            </WhenReady>
          ) : (
            list
          )}
        </div>
      </div>
    </>
  );
}
