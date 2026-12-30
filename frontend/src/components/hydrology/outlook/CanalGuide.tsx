import { say } from '../../../i18n/localise';

/** What each canal sign means, how often it was right, and what it is good for. */
export function CanalGuide() {
  const parts = [
    {
      name: say('Water signal dropped', 'পানির সংকেত কমেছে'),
      text: say(
        'Where the water signal fell between two pictures about a year apart, within 20 metres of canals on the map. On 509 places checked by hand, about 1 in 3 were real filling or plant cover; most others were muddy water. Use it to pick places to visit.',
        'প্রায় এক বছরের ব্যবধানে দুই ছবির মধ্যে, মানচিত্রে থাকা খালের ২০ মিটারের ভেতরে যেখানে পানির সংকেত কমেছে। হাতে যাচাই করা ৫০৯টি জায়গায় এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা উদ্ভিদ ছিল; বাকিগুলো বেশির ভাগ ঘোলা পানি। কোথায় যাবেন তা বাছতে ব্যবহার করুন।',
      ),
    },
    {
      name: say('Water may shrink within 12 months (experimental)', '১২ মাসে পানি কমতে পারে (পরীক্ষামূলক)'),
      text: say(
        'Where satellites may see less canal water next year. It helps to plan dredging, drainage and checks before the monsoon, because less water area means less room for rain. It does not tell unlawful filling from silt, seasonal fields or sandbars.',
        'আগামী বছর কোথায় খালে পানি কম দেখা যেতে পারে। খনন, নিষ্কাশন ও বর্ষার আগের যাচাই পরিকল্পনায় কাজে লাগে, কারণ পানির জায়গা কমলে বৃষ্টির পানি ধরার জায়গাও কমে। এটি অবৈধ ভরাটকে পলি, মৌসুমি জমি বা চর থেকে আলাদা করতে পারে না।',
      ),
    },
    {
      name: say('Ponds and wetlands that lost water', 'পানি হারানো পুকুর ও জলাভূমি'),
      text: say(
        'Ponds and wetlands of 0.3 to 100 hectares that were water most of last year and have barely been water since. In sharp pictures, about 7 in 10 strong signs and 4 in 10 weaker ones were real filling or plants. Start with the strong ones and treat all of them as places to check. After each monsoon every spot is looked at again: water that comes back makes filling less likely.',
        '০.৩ থেকে ১০০ হেক্টরের পুকুর ও জলাভূমি, যা গত বছর বেশির ভাগ সময় পানি ছিল কিন্তু এরপর প্রায় পানি নেই। স্পষ্ট ছবিতে যাচাইয়ে জোরালো লক্ষণের ১০টির প্রায় ৭টি আর দুর্বল লক্ষণের ১০টির ৪টি আসল ভরাট বা উদ্ভিদ ছিল। জোরালোগুলো দিয়ে শুরু করুন, আর সবগুলোকেই যাচাইয়ের জায়গা ধরুন। প্রতি বর্ষার পরে জায়গাগুলো আবার দেখা হয়: পানি ফিরলে ভরাটের সম্ভাবনা কমে।',
      ),
    },
    {
      name: say('Who can use this', 'কারা ব্যবহার করতে পারেন'),
      text: say(
        'City corporations, RAJUK, the Department of Environment and the Water Development Board can start from a short list instead of searching every canal and pond. Natural water bodies are protected by the Playground, Open Space, Park and Natural Water Reservoir Conservation Act 2000, and losing them makes flooding in towns worse.',
        'সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর ও পানি উন্নয়ন বোর্ড সব খাল-পুকুর না খুঁজে একটি ছোট তালিকা থেকে শুরু করতে পারে। প্রাকৃতিক জলাধার “খেলার মাঠ, উন্মুক্ত স্থান, উদ্যান ও প্রাকৃতিক জলাধার সংরক্ষণ আইন ২০০০” দিয়ে সুরক্ষিত, আর এগুলো হারালে শহরে জলাবদ্ধতা বাড়ে।',
      ),
    },
  ];
  return (
    <dl className="max-w-3xl text-sm leading-relaxed">
      {parts.map((p) => (
        <div key={p.name} className="grid gap-x-6 gap-y-1 border-t border-hair py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt className="font-semibold text-foam">{p.name}</dt>
          <dd className="text-mist">{p.text}</dd>
        </div>
      ))}
    </dl>
  );
}
