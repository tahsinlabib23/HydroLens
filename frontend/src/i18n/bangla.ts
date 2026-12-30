/** English text in the components -> Bangla. {0}, {1} stand for a changing part, such as a place or a number. */
export const BN: Record<string, string> = {
  // Names for which the server has no Bangla yet
  Ganges: 'গঙ্গা',
  'Pabna / Kushtia': 'পাবনা / কুষ্টিয়া',
  'Kushtia / Pabna': 'কুষ্টিয়া / পাবনা',
  'Lalmonirhat / Nilphamari': 'লালমনিরহাট / নীলফামারী',
  Bogura: 'বগুড়া',
  Sirajganj: 'সিরাজগঞ্জ',
  Munshiganj: 'মুন্সিগঞ্জ',

  // General
  'More information': 'আরও তথ্য',
  Place: 'এলাকা',
  Bangladesh: 'বাংলাদেশ',
  'this site': 'এই এলাকা',
  'this area': 'এই এলাকা',
  Clear: 'মুছুন',
  Close: 'বন্ধ করুন',
  Radar: 'রাডার',
  Satellite: 'স্যাটেলাইট',
  Ready: 'প্রস্তুত',
  Active: 'চালু',
  Baseline: 'তুলনার ভিত্তি',
  Unavailable: 'পাওয়া যায়নি',
  Processing: 'কাজ চলছে',
  completed: 'শেষ',
  running: 'চলছে',
  queued: 'অপেক্ষায়',
  failed: 'হয়নি',
  skipped: 'বাদ',
  partial: 'আংশিক',

  // App: scan anywhere and AI map
  'Scan Anywhere': 'যেকোনো জায়গা দেখুন',

  // Citizen reports
  Latitude: 'অক্ষাংশ',
  Longitude: 'দ্রাঘিমাংশ',
  Language: 'ভাষা',
  'e.g. C-04': 'যেমন C-04',
  'Length:': 'দৈর্ঘ্য:',
  'characters (': 'অক্ষর (',
  'Hide from the public': 'সবার কাছ থেকে লুকান',

  // Rain
  'No data': 'তথ্য নেই',
  'Daily rainfall': 'দৈনিক বৃষ্টি',

  // River banks
  'Observed water levels': 'মাপা পানির উচ্চতা',
  'Forecast water levels': 'পানির উচ্চতার পূর্বাভাস',
  '10-day forecast': '১০ দিনের পূর্বাভাস',
  '15-day forecast': '১৫ দিনের পূর্বাভাস',
  '{0} mm ({1}d)': '{0} মিমি ({1} দিন)',
  'Heuristic multi-driver factor, shown for context only. It does not change the forecast.':
    'কয়েকটি কারণ মিলিয়ে মোটামুটি গুণক, শুধু প্রসঙ্গের জন্য। এটি পূর্বাভাস বদলায় না।',

  // Map
  'Check {0} of {1}': 'মোট {1}টির মধ্যে {0} নম্বর',

  // Official follow-up
  Dismissed: 'বাতিল',
  dismissed: 'বাতিল',
  BWDB: 'পানি উন্নয়ন বোর্ড (BWDB)',
  DNCC: 'ঢাকা উত্তর সিটি (DNCC)',
  DSCC: 'ঢাকা দক্ষিণ সিটি (DSCC)',
  CCC: 'চট্টগ্রাম সিটি (CCC)',
  BIWTA: 'বিআইডব্লিউটিএ (BIWTA)',
  'Upazila Parishad': 'উপজেলা পরিষদ',
  'Department of Environment': 'পরিবেশ অধিদপ্তর',
  Open: 'খোলা',
  Assigned: 'দায়িত্ব দেওয়া হয়েছে',
  'Field checked': 'মাঠে দেখা হয়েছে',
  Resolved: 'মিটেছে',
  'False alarm': 'ভুল সতর্কতা',
  'Assign to officer': 'কর্মকর্তাকে দায়িত্ব দিন',
  'Mark as field checked': 'মাঠে দেখা হয়েছে লিখুন',
  'Close as resolved': 'মিটেছে বলে বন্ধ করুন',
  'Close as false alarm': 'ভুল সতর্কতা বলে বন্ধ করুন',
  'Open again': 'আবার খুলুন',
  'Send back for another check': 'আবার দেখতে পাঠান',
  'No officer yet': 'এখনো কর্মকর্তা নেই',
  Hide: 'লুকান',
  'Case file (PDF)': 'কেস ফাইল (পিডিএফ)',
  'Officer in charge': 'দায়িত্বপ্রাপ্ত কর্মকর্তা',
  'What was seen or decided': 'কী দেখা গেছে বা কী সিদ্ধান্ত হয়েছে',
  'Save without changing the step': 'ধাপ না বদলে রাখুন',
  'Enter the officer’s name to assign the case.': 'দায়িত্ব দিতে কর্মকর্তার নাম লিখুন।',
  'Write a note before moving to the next step.': 'পরের ধাপে যাওয়ার আগে একটি মন্তব্য লিখুন।',
  History: 'ইতিহাস',
  'Note or change': 'মন্তব্য বা বদল',
  'Someone else has just changed this case. Look at it again first.': 'এইমাত্র অন্য কেউ এই কেস বদলেছেন। আগে আবার দেখে নিন।',
  'Open → Assigned → Field checked → Resolved or False alarm.': 'খোলা → দায়িত্ব দেওয়া → মাঠে দেখা → মিটেছে বা ভুল সতর্কতা।',
  'Write the spot as two numbers, for example 22.3352, 91.8475.': 'জায়গাটি দুটি সংখ্যায় লিখুন, যেমন 22.3352, 91.8475।',
  'upazila reviewer': 'উপজেলা পর্যালোচক',
  'agency admin': 'সংস্থার অ্যাডমিন',
  system: 'সিস্টেম',
  'All Pilots': 'সব এলাকা',
  'Open Case': 'কেস খুলুন',
  'Recent activity': 'সাম্প্রতিক কাজ',

  // Download reports
  'Download reports': 'রিপোর্ট ডাউনলোড',
  'PDF report': 'পিডিএফ রিপোর্ট',
  'Map shapes': 'মানচিত্রের আকৃতি',
  'Satellite image': 'স্যাটেলাইট ছবি',

  // Before and after images
  'AI model': 'এআই মডেল',
  'Running AI scan…': 'এআই পরীক্ষা চলছে…',
  'Cloud-Proof': 'মেঘেও দেখা যায়',
  'Radar sees through monsoon clouds when normal satellite photos are blocked.': 'বর্ষার মেঘে সাধারণ ছবি ঢাকা পড়লেও রাডারে দেখা যায়।',
  'No cached 24-month spectral series loaded for this pilot yet. Click any red hotspot on the map to sample it.':
    'এই এলাকার ২৪ মাসের তথ্য এখনো আনা হয়নি। মানচিত্রে লাল জায়গায় ক্লিক করুন।',
  'Sensor collection': 'স্যাটেলাইট',
  'Start date': 'শুরুর তারিখ',
  'End date': 'শেষ তারিখ',
  Optical: 'সাধারণ ছবি',
  'Split:': 'ভাগ:',

  // Text and codes that come from the server
  'Upload official DLRS CS/RS/BS mouza GeoJSON via /api/v1/regions/{id}/legal-baselines for legal parcel matching.':
    'জমির দাগ মেলাতে সরকারি মৌজা ম্যাপ (GeoJSON) আপলোড করতে হবে।',
  awaiting: 'অপেক্ষায়',
  awaiting_official_upload: 'সরকারি ফাইলের অপেক্ষায়',
  api_key_required: 'সংযোগের চাবি (API key) লাগবে',
  sqlite_local: 'এই কম্পিউটারে (SQLite)',
  local_filesystem: 'এই কম্পিউটারে',
  preliminary_screening_pending_field_verification: 'প্রাথমিক বাছাই, মাঠে যাচাই বাকি',
  'Radar (SAR) U-Net scores are measured against ESA WorldCover 2021 land-cover classes, not field-checked{0}':
    'রাডার মডেলের স্কোর মাপা হয়েছে ২০২১ সালের একটি সাধারণ ভূমি-আবরণ মানচিত্রের (ESA WorldCover) সঙ্গে মিলিয়ে, মাঠে যাচাই করে নয়। তাই স্কোর ভালো হলেও এটি কচুরিপানা বা আটকে যাওয়া খাল ঠিক ধরে, তা প্রমাণ হয় না। নির্ভর করার আগে মাঠে যাচাই করুন।',
  'CHIRPS v3 Final RNL is a gridded rainfall estimate{0}':
    'এটি প্রায় ৫.৬ কিমি ঘরে ভাগ করা বৃষ্টির অনুমান, বৃষ্টিমাপক যন্ত্রের সরাসরি মাপ নয়। পাঁচ দিনের মোট বৃষ্টি হিসাব করে দিনে ভাগ করা হয়। এটি এলাকার সাধারণ চিত্র দেয়; কোনো খালের বৃষ্টি, নদীর পানির উচ্চতা, বন্যার সতর্কতা বা পূর্বাভাস নয়। সর্বশেষ দিনের তথ্য আসতে দেরি হতে পারে। তারিখ ইউটিসি সময়ে।',
  'Across {0} to {1} ({2} yrs), {3} ha eroded (land -> water) and {4} ha of new sandbar formed. Top cutting bend lost {5} ha (~{6} m/yr) behind {7} building(s).':
    '{0} থেকে {1} ({2} বছর): {3} হেক্টর জমি ভেঙে পানি হয়েছে, {4} হেক্টর নতুন চর জেগেছে। সবচেয়ে বেশি ভাঙা বাঁকে গেছে {5} হেক্টর (বছরে প্রায় {6} মিটার), তার পেছনে {7}টি ভবন আছে।',
  'Across {0} to {1} ({2} yrs), {3} ha eroded and {4} ha accreted with no >=0.5 ha concentrated bend cut.':
    '{0} থেকে {1} ({2} বছর): {3} হেক্টর ভেঙেছে, {4} হেক্টর জেগেছে। এক জায়গায় ০.৫ হেক্টর বা তার বেশি ভাঙা কোনো বাঁক পাওয়া যায়নি।',

  "This transect already has an optical bank from after mid-October, so the radar update isn't needed.":
    'এই রেখায় মধ্য অক্টোবরের পরের সাধারণ ছবির তীর আছে, তাই রাডারের দরকার হয়নি।',
  'No radar water-to-land edge within {0} m of the last optical bank.': 'আগের তীরের {0} মিটারের মধ্যে রাডারে কোনো তীর পাওয়া যায়নি।',
  'No November {0} radar composite for this region yet (run scripts/build_radar_banklines.py).': 'এই এলাকার {0} সালের নভেম্বরের রাডার ছবি এখনো তৈরি হয়নি।',
  // Erosion and canal cards
  '· {0} → {1} ({2} yrs)': '· {0} → {1} ({2} বছর)',
  '{0} yrs': '{0} বছর',
  '{0} S2 ({1})': '{0}টি স্যাটেলাইট ছবি ({1})',
  'Counts buildings, schools, clinics, roads and embankments from OpenStreetMap within 150 m of the changes.':
    'পরিবর্তনের ১৫০ মিটারের মধ্যে থাকা ভবন, স্কুল, ক্লিনিক, রাস্তা ও বাঁধ গোনা হয় (OpenStreetMap থেকে)।',
  'Water signal dropped': 'পানির সংকেত কমেছে',
  '(this card, top box): where the water signal fell between two images about a year apart, within 20 m of mapped canals. On 509 hand-checked points about 1 in 3 such places were real filling or plant cover (most others were muddy water). Use it to pick places to visit.':
    '(এই কার্ডের উপরের বাক্স): প্রায় এক বছরের ব্যবধানের দুটি ছবিতে, ম্যাপ করা খালের ২০ মিটারের মধ্যে যেখানে পানির সংকেত কমেছে। হাতে যাচাই করা ৫০৯টি বিন্দুতে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা গাছপালা ছিল (বাকিগুলো বেশির ভাগ ঘোলা পানি)। কোথায় দেখতে যাবেন তা বাছতে ব্যবহার করুন।',
  'Pond / wetland water-loss candidates': 'যেসব পুকুর বা জলাভূমির পানি কমেছে',
  '(purple map patches): ponds and wetlands (0.3–100 ha) along waterways that were water most of last year and have barely been water since, on every optical and radar image. In high-resolution image checks, about 7 in 10 "strong" and 4 in 10 "possible" signs were real filling or plant choking, so start with the strong ones and treat all of them as places to check, not as proof. After each monsoon every spot is looked at again: water coming back makes filling less likely.':
    '(মানচিত্রে বেগুনি অংশ): জলপথের পাশের পুকুর ও জলাভূমি (০.৩–১০০ হেক্টর), যেখানে আগের বছর বেশির ভাগ সময় পানি ছিল কিন্তু এরপর সাধারণ ও রাডার ছবিতে পানি প্রায় দেখা যায়নি। স্পষ্ট ছবিতে মিলিয়ে “জোরালো” লক্ষণের ১০টির প্রায় ৭টি আর “সম্ভাব্য” লক্ষণের ১০টির প্রায় ৪টি সত্যিই ভরাট বা গাছপালায় আটকানো ছিল। তাই জোরালোগুলো আগে দেখুন; কোনোটিই প্রমাণ নয়, যাচাইয়ের জায়গা। প্রতি বর্ষার পর আবার দেখা হয়: পানি ফিরলে ভরাটের সম্ভাবনা কমে।',
  'city corporations, RAJUK, the Department of Environment and BWDB can start from a ranked short list instead of searching every canal and pond. Natural water bodies such as ponds and wetlands are protected under the Playground, Open Space, Park and Natural Water Reservoir Conservation Act 2000, and losing them worsens urban flooding. Narrow canals under about 30 m wide are below what the free 10 m satellites can judge reliably.':
    'সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর ও পানি উন্নয়ন বোর্ড প্রতিটি খাল-পুকুর না খুঁজে একটি ছোট সাজানো তালিকা থেকে শুরু করতে পারে। খেলার মাঠ, উন্মুক্ত স্থান, উদ্যান ও প্রাকৃতিক জলাধার সংরক্ষণ আইন, ২০০০ অনুযায়ী পুকুর ও জলাভূমির মতো প্রাকৃতিক জলাধার সুরক্ষিত; এগুলো হারালে শহরে জলাবদ্ধতা বাড়ে। প্রায় ৩০ মিটারের কম চওড়া খাল বিনামূল্যের ১০ মিটারের স্যাটেলাইট ছবিতে নির্ভরযোগ্যভাবে বোঝা যায় না।',
};

/** Written in both languages for English mode. Bangla mode shows the part before the English. */
export const BN_ONLY = [
  'স্থানীয় নাগরিক · Local Citizen',
];
