# HydroLens public usability and accessibility review

## What a visitor needs to know

The first screen should answer four questions in order. Which place am I looking at? What changed and when? How certain is that? What can I do next?

## Findings and acceptance checks

| Priority | Observed behavior | Recommended change and how to verify it |
|---|---|---|
| 1 | Searching for Savar moved the map while the selected place remained Sariakandi, Bogura. The national view also showed a local satellite age with an empty place picker. | Track the viewed location separately from the analysis location. When they differ, hide unrelated results, block mismatched exports and show what data exists for the viewed area. Test Savar after Sariakandi, then return to Whole country. Check the heading, dates, map, report and download all agree. |
| 1 | Changing the place in Citizen Reports returned to the map. Conditional rendering unmounts the form, so local draft state can be lost. Bank erosion is preselected and a blank note becomes an erosion report. | Stay in the current task. Require an explicit category. Preserve the draft and ask before applying it to another place. Preview the location, photo and public information before submission. Reset the old GPS point and name after success. |
| 1 | Search matched Kazipur and Dhaka but returned nothing for কাজীপুর and ঢাকা. Search checks pilot labels, districts and administrative names, despite promising any river. Empty results look like no response. | Index Bangla and English aliases, show district and data availability beside each result, and announce result counts. Test both spellings, a river without a saved analysis, and a nonexistent place. Offer browsing if search fails. |
| 1 | The flood page retained English data cards, explanations and outage messages in Bangla mode. The interface returned to English on reload. | Persist language and translate the full journey, including missing data, units, help and downloads. Mark embedded English text with its language. Verify a Bangla-only visitor can tell whether the forecast is available. |
| 1 | The map says Live Map even when showing older comparisons. Ramchandrapur displayed 97.4 ha under Maybe filled and Critical Risk beside nearby buildings. Those figures cannot establish confirmed filling or damage. | Lead with the two image dates and observed water change. Separate possible causes, inspection priority, nearby assets and confirmed reports. Explain what the rating measures. Keep one user-selected unit with a conversion option. Verify that a reader can explain the distinction between nearby and affected. |
| 2 | On a 390 × 844 screen the map search began around 1,557 px and the canvas around 1,754 px down the page. At 320 px wide in Bangla the map began around 1,903 px down. At 1366 × 768 only the top of the map was initially visible. | Put the language toggle and one place search at the top. Follow with the result, its date and a choice of list or map. Collapse the tutorial and put maintenance information under Data status. Keep the search and primary action in the first phone viewport. |
| 2 | Download Reports opened without moving focus into the dialog. Tab continued to the background. Escape left both the download dialog and tour open in separate tests. | Move focus inside, contain Tab and Shift+Tab for modal dialogs, support Escape, and restore focus to the opener. For a nonmodal tour, provide a persistent keyboard-accessible exit. Announce section changes. |
| 2 | The visible বাংলা button had the accessible name Show in Bangla. The submit button measured 3.76 to 1 contrast and Bank Breaking measured 4.35 to 1. | Include the visible words in the accessible name. Darken button and secondary text colors to reach at least 4.5 to 1 for these small labels. Retest all category selections and focus states. |
| 2 | Keyboard panning and zoom exist. The canvas instructions are English. Some tasks still ask people to click the map or draw a line. | Provide equivalent place and segment lists, accessible data tables for charts and keyboard methods for selecting map features. Pair colors with labels or patterns. Verify with a screen reader and keyboard only. |
| 3 | Daily and weekly job states, forecast scorecard age, government workflows and research tools compete with public tasks. | Keep image age and forecast availability by the relevant result. Move diagnostics and officer tools into clearly named secondary sections. Offer a plain-language one-page report before technical downloads. |

## Suggested public result

**Ramchandrapur Khal, Dhaka**  
26 March 2025 to 6 March 2026

Satellite images showed about 97 hectares where water was visible earlier and was no longer visible in the later image. The cause is unconfirmed. Seasonal changes, vegetation or filling could explain it.

**রামচন্দ্রপুর খাল, ঢাকা**  
২৬ মার্চ ২০২৫ থেকে ৬ মার্চ ২০২৬

আগের ছবিতে প্রায় ৯৭ হেক্টর এলাকায় পানি দেখা গিয়েছিল। পরের ছবিতে সেখানে পানি দেখা যায়নি। কারণ এখনও নিশ্চিত নয়। মৌসুমি পরিবর্তন, জলজ উদ্ভিদ বা ভরাটের কারণে এমন হতে পারে।

Actions: Compare images · Report what you see · Download summary

## Implementation references

- Location and navigation — `frontend/src/App.tsx`, `frontend/src/components/map/MapStage.tsx`, `bangladesh-map.js`
- Explanations — `frontend/src/components/map/InspectorPanel.tsx`, `frontend/src/components/hydrology/ForecastSuiteCards.tsx`
- Reporting — `frontend/src/components/community/CommunityPanel.tsx`, `frontend/src/components/reports/EvidenceModal.tsx`
- Language and keyboard — `frontend/src/utils/i18n.ts`, `frontend/src/components/layout/GuidedTourOverlay.tsx`, `frontend/src/index.css`

## Test scope

Inspected the built React dashboard in headless Chrome with Playwright, axe and manual keyboard checks. Tested 1366 × 768 desktop, 390 × 844 mobile emulation and a 320 px Bangla layout. Covered the overview, canal selection, satellite comparison, flood page, reporting, official follow-up, tour and downloads. The tested phone layouts fit horizontally. Existing skip navigation, focus styling, reduced-motion CSS, voice assistance and bilingual report categories are worth keeping.

The loopback server was unreachable, so browser requests used FastAPI TestClient and a temporary copy of the local database. External feeds were unavailable by design. No reports were submitted. Successful live forecasts, physical phones, screen-reader behavior and comprehension by residents remain unverified. This review is not a compliance certification.

## Resident test before release

Ask Bangla-first visitors, including someone who uses a screen reader and someone unfamiliar with maps, to find their upazila, explain the latest change and its date, tell whether a forecast is available, and prepare a report without submitting it. Avoid coaching. Record mismatched locations, mistaken claims of confirmed damage, time to first useful answer and where people ask for help. Repeat after changes with different locations.

## Fix status (18 Dec 2026)

| Finding | Status |
|---|---|
| Savar search kept showing Sariakandi | **Fixed.** A place without saved checks opens on the country map. The selected place's results, image age and exposure are hidden, and a banner offers the nearest checked place or Scan Anywhere. The map stays on the searched place. |
| Bangla search found nothing; rivers not searchable | **Fixed.** Searches English and Bangla across checked places, rivers, divisions, districts, upazilas, towns and unions (the place-label file). Places with saved checks are listed first. The result count is announced, and an empty result gives a hint. |
| Language reset on reload | **Fixed.** The language is stored in the browser, and the page's `lang` attribute follows it. |
| Flood page English in Bangla mode | **Fixed.** Every label, tile, badge, help tip, button and message on the flood page is in Bangla: the river forecast, Haor flash flood, danger level, past floods, gauge, riverbank, canal, riverbank forecaster, canal blockage test, 40-year water and rain. Each card has a plain Bangla line saying whether a result is available. The English explanations written by the server fold under "ইংরেজিতে পুরো ব্যাখ্যা" and are marked `lang="en"`. Only proper names (gauge stations, basins) stay in English. |
| Citizen report: preset erosion type, lost draft, jump to map | **Fixed.** No preset type, and Send stays disabled until one is chosen. The draft is kept in the browser. Changing place stays in the section and asks before filing the draft under the new place. A "before you send" preview shows the location, the photo and what is public. Everything resets after success. |
| "Live Map", "Maybe filled 97 ha", "Critical risk" | **Fixed wording.** "Map"; "Water no longer seen (cause unconfirmed: seasonal change, plants or filling)"; the nearby-buildings badge now reads "Check priority", with "near, not confirmed affected". The canal card explains why its figure differs from the map panel's. The riverbank card no longer appears on canal places. |
| Phone layout | **Improved.** At 390 px the place picker is at about 500 px and the search at about 690 px (was about 1,560 px). The guide starts folded on phones, and file and job status moved under "Data status". |
| Dialog focus and Escape | **Fixed** for Download reports and the printable summary (focus moves in, Tab is kept inside, Escape closes, focus returns to the opener). The tour closes with Escape, has a labelled close button, and is now plain and bilingual. |
| বাংলা button name; contrast | **Fixed.** The accessible name contains the visible text. The submit button is darker (emerald-700, about 5.5:1), and report-type labels use slate-700. |
| Keyboard alternatives to clicking the map | **Fixed.** In every map-click task (Scan Anywhere, riverbank line, canal blockage spot, watch-zone points), a circle marks the map centre. "Add a point under the circle" or Enter on the map places a point there; the arrow keys move the map and search jumps to a place. Step instructions say so in both languages. |
| Charts without text alternatives | **Fixed** on the flood page. River-flow forecast, 40-year water and daily rain each have "Show the numbers as a table" (a real table with headers). The satellite-review page now has them too: model scores by version, and the monthly water / plant / built-up readings for a spot (three decimals kept). |
| Screen-reader test with a real user; resident test | **Not done.** Still needed. |
