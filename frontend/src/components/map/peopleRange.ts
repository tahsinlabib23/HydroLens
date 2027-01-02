// "about 300 to 1,100 people": the two ends come from two estimates, so exact figures would promise too much.
// Same rounding as _about() in canalwatchai/assistant.py.
const BN = '০১২৩৪৫৬৭৮৯';
const show = (n: number, bn: boolean) => {
  const text = n.toLocaleString('en-US');
  return bn ? text.replace(/\d/g, (d) => BN[Number(d)]) : text;
};

export function roundPeople(n: number): number {
  const step = n < 100 ? 10 : n < 1000 ? 50 : 100;
  return Math.round(n / step) * step;
}

export function peopleRange(low: number | null | undefined, high: number | null | undefined, lang: 'en' | 'bn' = 'en'): string {
  const bn = lang === 'bn';
  if (low == null || high == null) return bn ? 'মানুষের সংখ্যা জানা নেই' : 'number of people not known';
  const [a, b] = [roundPeople(low), roundPeople(high)];
  if (b === 0) return high < 1 ? (bn ? 'কোনো মানুষ গোনা হয়নি' : 'no people counted') : (bn ? '১০ জনের কম মানুষ' : 'fewer than 10 people');
  if (a === b) return bn ? `প্রায় ${show(a, bn)} জন মানুষ` : `about ${show(a, bn)} people`;
  if (a === 0) return bn ? `সর্বোচ্চ প্রায় ${show(b, bn)} জন মানুষ` : `up to about ${show(b, bn)} people`;
  return bn ? `প্রায় ${show(a, bn)} থেকে ${show(b, bn)} জন মানুষ` : `about ${show(a, bn)} to ${show(b, bn)} people`;
}
