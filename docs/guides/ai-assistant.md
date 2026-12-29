# The chat assistant (Google Vertex AI)

The round chat button (a glossy green speech bubble, bottom right) opens a chat that answers in English or Bangla. The model is Gemini on Google Cloud
Vertex AI. It answers from this app's own saved results through six read-only tools (`canalwatchai/assistant.py`):
find a place, latest satellite check, pond warnings, riverbank risk, weather, and open a place or section on the page.
It cannot write anything, and it cannot see citizen reports, cases, officers' names or settings.

## Switch it on

1. In Google Cloud, get an API key for Vertex AI. Google has two kinds:
   - **Express mode key**: https://console.cloud.google.com/expressmode (for @gmail.com accounts; Google offers new users
     a free 90-day trial).
   - **Standard key**: needs a project with billing on and the Vertex AI API (`aiplatform.googleapis.com`) enabled. Then
     https://console.cloud.google.com/apis/credentials, "Create credentials", "API key", and tie it to a service account.
     Restrict the key to the Vertex AI API.
2. Open `.env` in the project folder and add the key. Never paste it into a chat, a document or git.

       VERTEX_API_KEY=your key
       VERTEX_PROJECT=            (the project id; only for a standard key)

3. Test it. This sends one question, which costs a fraction of a cent:

       .venv\Scripts\python.exe -m canalwatchai.assistant

4. Restart the app.

If the test says `bad_setup`, the line above it is Google's own reason:

- `API key not valid`: the key is incomplete, deleted or not a key.
- `Requests to this API ... are blocked`: the key belongs to another Google service, for example a "Gemini API Key" from
  AI Studio. Use one whose restriction is the Vertex AI API.

On 24 Dec 2026 a key bound to the project's express-mode service account worked with `gemini-3.8-flash` and
`VERTEX_PROJECT` filled in, although Google's express-mode list did not name that model.

## Checks on the answers

Gemini once wrote the year 2023 for a picture from 2025. So the app now compares every number in an answer with the data
it looked up. If one is not there, Gemini must write the answer again; if it is still wrong, no answer is shown. Bangla
dates are written out by the app. This does not catch a right number used for the wrong thing, a wrong month name, whole
numbers up to 12, or numbers spelled as words. So answers can still be wrong.

## What was tried

On 24 Dec 2026 about 110 questions were asked with the real key, in English, Bangla and Bangla written in English letters:
every tool, places that are not watched, unclear text, help with the site, follow-up questions, and attempts to misuse it.
Found and fixed: made-up answers about the PDF and update dates (the facts are now in `SYSTEM`; change them there when the
site changes), places spelled differently, river stretches without a page, totals over all places, and a reply that never came.

## Cost

Prices per million tokens on 24 Dec 2026 (https://cloud.google.com/vertex-ai/generative-ai/pricing):

| Model | Input | Output |
|---|---|---|
| `gemini-3.5-flash-lite` (default) | $0.30 | $2.50 |
| `gemini-3.8-flash` | $0.75, then $1.50 from 1 January 2027 | $3.75, then $7.50 |
| `gemini-4-hydrogen` | $1.50 | $7.50 |

Thinking is billed as output, so the app asks the two bigger models to think at the LOW level. Seven real questions to
`gemini-3.8-flash` cost $0.001 to $0.004 each, or twice that from January. A corrected answer costs more. To limit spending:

- `ASSISTANT_DAILY_LIMIT` (100) is the most questions a day for the whole site, counted in `.data/assistant_usage.json`.
- One visitor can ask 8 questions a minute and 30 a day. One question makes at most 6 calls to Google.
- Also set a budget alert in Google Cloud Billing. An alert only sends an email; it does not stop spending.

## Privacy

The question, the last 8 messages and the place on screen are sent to Google. The chat window does not say
so; the Privacy page linked at the bottom of the site does. The app does not save conversations. The key stays on the server and is never sent to the page.

Before the site goes online, the limits per visitor need the real visitor address from the web server in front of the app.
