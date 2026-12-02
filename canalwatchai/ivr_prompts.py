"""Canonical Bangla wording and optional public audio settings for IVR prompts."""

PROMPTS = {
    "welcome": "ক্যানালওয়াচ এআই। এই সেবা প্রাথমিক স্যাটেলাইট পর্যবেক্ষণ দেয়।",
    "main_menu": (
        "ফসলের মৌসুমের তথ্যের জন্য ১ চাপুন। নদীর তীর বা খালের পরিবর্তনের তথ্যের জন্য ২ চাপুন। "
        "বেনামি মাঠ পর্যবেক্ষণ জমা দিতে ৩ চাপুন।"
    ),
    "crop_response": (
        "এই এলাকার জন্য যাচাইকৃত ফসল রোপণের সময় বা নিরাপদ ফসল পরামর্শ এখনো নেই। "
        "সরকারি আঞ্চলিক কৃষি ক্যালেন্ডার দেখুন বা স্থানীয় কৃষি কর্মকর্তার পরামর্শ নিন।"
    ),
    "bank_response": (
        "এই এলাকার জন্য মাঠে যাচাই করা বর্তমান নদীভাঙন বা খাল পরিবর্তনের গতি নেই। "
        "ড্যাশবোর্ডে আঁকা জেআরসি জলরেখা বিশ্লেষণ কেবল ঐতিহাসিক অনুসন্ধান, পূর্বাভাস নয়।"
    ),
    "observation_menu": (
        "নদীর তীর বা খালের পরিবর্তনের জন্য ১ চাপুন। বাধা বা ভরাটের জন্য ২ চাপুন। "
        "বন্যার জন্য ৩ চাপুন।"
    ),
    "no_selection": "কোনো নির্বাচন পাওয়া যায়নি। ধন্যবাদ।",
    "invalid_choice": "এই নির্বাচনটি চেনা যায়নি। ধন্যবাদ।",
    "report_acknowledged": "ধন্যবাদ। আপনার বেনামি প্রতিবেদন যাচাইয়ের অপেক্ষায় আছে।",
}

TWILIO_AUDIO_SETTINGS = {
    "welcome": "TWILIO_BN_AUDIO_URL",
    "main_menu": "TWILIO_BN_MENU_AUDIO_URL",
    "crop_response": "TWILIO_BN_CROP_AUDIO_URL",
    "bank_response": "TWILIO_BN_BANK_AUDIO_URL",
    "observation_menu": "TWILIO_BN_OBSERVATION_AUDIO_URL",
    "no_selection": "TWILIO_BN_NO_SELECTION_AUDIO_URL",
    "invalid_choice": "TWILIO_BN_INVALID_AUDIO_URL",
    "report_acknowledged": "TWILIO_BN_REPORT_ACK_AUDIO_URL",
}
