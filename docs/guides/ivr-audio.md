# Local Bangla IVR audio preview

CanalWatchAI includes an optional local generator for draft Bengali phone prompts. It does not need a paid speech service and runs synthesis on this computer. The generated clips are for listening and wording review; the voice and pronunciations have not been approved by a local Bangla speaker and are not wired into live phone calls.

## Generate clips

The optional Piper package is separate from the API's required dependencies. From the project root, install it into the ignored local data folder and run the generator:

```powershell
python -m pip install --target .data/tts_runtime -r requirements-tts.txt
python scripts/generate_bangla_ivr_audio.py
```

The generator expects the `bn_BD-google-medium` ONNX model and JSON beside it in `.data/telephony_prompts/model/`. Download them and retain a local source/hash record with:

```powershell
python scripts/download_bangla_ivr_model.py
```

Then run `python scripts/generate_bangla_ivr_audio.py`. The model files stay out of source control. The downloader skips existing files and writes local file hashes to `source.json`.

The dashboard serves fixed-name WAV previews from the local API at `/api/v1/telephony/audio/{prompt_id}.wav`. The IDs are `welcome`, `main_menu`, `crop_response`, `bank_response`, `observation_menu`, `no_selection`, `invalid_choice`, and `report_acknowledged`.

## Local-speaker review sheet

The eight preview files are available from the current local app at `http://127.0.0.1:8022/api/v1/telephony/audio/{prompt_id}.wav`. The dashboard's **Voice options preview only** controls link to a local [speaker-review page](http://127.0.0.1:8022/guide/ivr-audio-review) with all eight scripts, audio players, and a JSON export. The export is downloaded in the browser and is not uploaded. The direct **Listen** links below also work; if the dashboard moves to another port, use its current origin and append `/api/v1/telephony/audio/{prompt_id}.wav`. Do not publish or connect these drafts to live calls until a Bangladesh-local Bangla speaker has reviewed them.

| ID / file | Listen | Intended meaning to check | Draft Bengali wording |
| --- | --- | --- |
| `welcome.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/welcome.wav) | Identifies CanalWatchAI and says this service gives preliminary satellite monitoring. | ক্যানালওয়াচ এআই। এই সেবা প্রাথমিক স্যাটেলাইট পর্যবেক্ষণ দেয়। |
| `main_menu.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/main_menu.wav) | Press 1 for crop-season information, 2 for riverbank/canal change, and 3 for an anonymous field report. | ফসলের মৌসুমের তথ্যের জন্য ১ চাপুন। নদীর তীর বা খালের পরিবর্তনের তথ্যের জন্য ২ চাপুন। বেনামি মাঠ পর্যবেক্ষণ জমা দিতে ৩ চাপুন। |
| `crop_response.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/crop_response.wav) | Says verified planting timing/safe crop advice is unavailable and refers the caller to official regional calendars or a local agriculture officer. | এই এলাকার জন্য যাচাইকৃত ফসল রোপণের সময় বা নিরাপদ ফসল পরামর্শ এখনো নেই। সরকারি আঞ্চলিক কৃষি ক্যালেন্ডার দেখুন বা স্থানীয় কৃষি কর্মকর্তার পরামর্শ নিন। |
| `bank_response.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/bank_response.wav) | Says current field-verified bank/canal change speed is unavailable and JRC history is exploratory, not a forecast. | এই এলাকার জন্য মাঠে যাচাই করা বর্তমান নদীভাঙন বা খাল পরিবর্তনের গতি নেই। ড্যাশবোর্ডে আঁকা জেআরসি জলরেখা বিশ্লেষণ কেবল ঐতিহাসিক অনুসন্ধান, পূর্বাভাস নয়। |
| `observation_menu.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/observation_menu.wav) | Press 1 for bank/canal change, 2 for obstruction/fill, and 3 for flooding. | নদীর তীর বা খালের পরিবর্তনের জন্য ১ চাপুন। বাধা বা ভরাটের জন্য ২ চাপুন। বন্যার জন্য ৩ চাপুন। |
| `no_selection.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/no_selection.wav) | Clearly and politely says no choice was received. | কোনো নির্বাচন পাওয়া যায়নি। ধন্যবাদ। |
| `invalid_choice.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/invalid_choice.wav) | Clearly and politely says the selection was not recognized. | এই নির্বাচনটি চেনা যায়নি। ধন্যবাদ। |
| `report_acknowledged.wav` | [Listen](http://127.0.0.1:8022/api/v1/telephony/audio/report_acknowledged.wav) | Says the anonymous report is waiting for verification. | ধন্যবাদ। আপনার বেনামি প্রতিবেদন যাচাইয়ের অপেক্ষায় আছে। |

For each clip, ask the reviewer to record:

- **Pronunciation:** correct, or exact word/syllable to fix.
- **Dialect/naturalness:** natural in the intended Bangladesh audience; note the preferred wording.
- **Numbers and abbreviations:** especially ১/২/৩ and the spoken form of `JRC`.
- **Audio quality:** understandable at normal phone volume and pace; note any clipped, noisy, or confusing section.
- **Decision:** approve this draft for another review, request wording/audio correction, or reject it.

Reviewer hand-back format: `ID | timestamp/word | suggested Bengali correction | reason`. Keep the original script and revised wording together. Any correction should be regenerated and listened to again before a production call test. This is a language review, not approval of the underlying monitoring, forecast, or crop advice.

When a telephony account and HTTPS deployment are available, the corresponding reviewed public clip URLs can be set as `TWILIO_BN_AUDIO_URL`, `TWILIO_BN_MENU_AUDIO_URL`, `TWILIO_BN_CROP_AUDIO_URL`, `TWILIO_BN_BANK_AUDIO_URL`, `TWILIO_BN_OBSERVATION_AUDIO_URL`, `TWILIO_BN_NO_SELECTION_AUDIO_URL`, `TWILIO_BN_INVALID_AUDIO_URL`, and `TWILIO_BN_REPORT_ACK_AUDIO_URL`. A local HTTP endpoint is not a valid Twilio media URL; the deployment must serve each clip over HTTPS.

## Attribution and limits

- Piper TTS 1.8.0 is licensed GPL-3.0-or-later. See [Piper's official repository](https://github.com/OHF-Voice/piper1-gpl) and [Python API documentation](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/API_PYTHON.md).
- The `bn_BD-google-medium` voice card identifies Bengali (Bangladesh) and Bengali (India), 16 speakers, medium quality, 22,050 Hz. It names OpenSLR 37 data under CC BY-SA 4.0 and CMU Indic material under the terms reproduced in the [model card](https://huggingface.co/rhasspy/piper-voices/blob/main/bn/bn_BD/google/medium/MODEL_CARD).
- `.data/telephony_prompts/manifest.json` records the prompt text, output hashes, model hash, and attribution. Keep that provenance when handling the generated clips, and review applicable terms before redistributing them.
- A model locale label does not establish that the speech sounds natural in every Bangladeshi dialect. Ask a local speaker to review each prompt for pronunciation, dialect, number reading, clarity, and accessibility before any public use.
- Live calls still require a telephony account, an allowlisted destination, an HTTPS public endpoint, and publicly reachable approved prompt files. This optional local preview does not provide those services or incur phone-call charges.
