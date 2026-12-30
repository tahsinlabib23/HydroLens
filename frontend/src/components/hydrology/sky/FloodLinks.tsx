import { ArrowUpRight } from 'lucide-react';
import { say } from '../../../i18n/localise';

/** The official pages for river levels and flood warnings. HydroLens has no flood forecast of its own. */
export function FloodLinks() {
  const links = [
    { href: 'https://ffwc.gov.bd/app/observed-water-level', name: say('Observed water levels', 'এখনকার পানির উচ্চতা') },
    { href: 'https://ffwc.gov.bd/app/forecast-water-level', name: say('Forecast water levels', 'পানির উচ্চতার পূর্বাভাস') },
    { href: 'https://ffwc.gov.bd/app/ten-days-forecast', name: say('10-day forecast', '১০ দিনের পূর্বাভাস') },
    { href: 'https://ffwc.gov.bd/app/fifteen-days-forecast', name: say('15-day forecast', '১৫ দিনের পূর্বাভাস') },
  ];
  return (
    <section className="grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div>
        <h3 className="text-[22px] font-bold leading-snug tracking-[-0.01em] text-foam">{say('Is a flood coming? Ask the official centre', 'বন্যা আসছে? সরকারি কেন্দ্রে দেখুন')}</h3>
        <p className="mt-2.5 text-sm leading-relaxed text-mist">
          {say(
            'HydroLens does not forecast floods. For river levels and flood warnings, use the official Flood Forecasting and Warning Centre (FFWC, BWDB). Check the update time on each page.',
            'HydroLens বন্যার পূর্বাভাস দেয় না। নদীর পানির উচ্চতা ও বন্যা সতর্কবার্তার জন্য সরকারি বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র (FFWC, পাউবো) দেখুন। প্রতিটি পাতায় হালনাগাদের সময় দেখে নিন।',
          )}
        </p>
      </div>
      <ul className="border-t border-line sm:grid sm:grid-cols-2 sm:gap-x-8">
        {links.map((link) => (
          <li key={link.href} className="border-b border-line">
            <a href={link.href} target="_blank" rel="noopener noreferrer" className="group flex min-h-[54px] items-center justify-between gap-4 py-2 text-[15px] font-semibold text-foam hover:text-accent-text">
              {link.name}
              <ArrowUpRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-mist transition-transform duration-300 ease-river group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent-text" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
