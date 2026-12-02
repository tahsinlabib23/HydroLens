# Local Bangla audio review form

Use the local browser [speaker-review page](http://127.0.0.1:8022/guide/ivr-audio-review) to play all eight WAV clips and download a JSON review, or complete this printable form with the previews listed in the [audio preview guide](ivr-audio.md). The current dashboard and clip links are served from `http://127.0.0.1:8022/`; the guide has a direct **Listen** link for every clip.

This is a wording, pronunciation, dialect, and clarity review of machine-generated drafts. It does not validate the satellite analysis or approve live calls. Do not enter a reviewer’s full name, phone number, or other personal information here.

For each clip, listen once without reading the script, then again while following the intended meaning in the guide. Pay particular attention to the spoken digits ১/২/৩, the abbreviation JRC, and whether a caller could understand the prompt at ordinary phone volume.

## Review record

Reviewer’s Bangla variety/region (optional):

Date reviewed (include timezone):

General notes:

## Clip decisions

### `welcome.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `main_menu.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Are choices ১, ২, and ৩ easy to distinguish: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `crop_response.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `bank_response.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Is “JRC” understandable when spoken: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `observation_menu.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Are choices ১, ২, and ৩ easy to distinguish: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `no_selection.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `invalid_choice.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

### `report_acknowledged.wav`

- Pronunciation and naturalness:
- Understandable at ordinary phone volume: yes / no
- Exact word or timestamp needing correction:
- Suggested wording:
- Decision: keep draft for another review / revise and listen again / reject

Return the completed form with corrections in `clip ID | timestamp/word | suggested Bengali wording | reason` format. Any corrected wording must be regenerated and listened to again before a production call test. Keep the original script alongside every revision.
