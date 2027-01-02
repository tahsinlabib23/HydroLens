# Browser tests

These tests open the built site in Chromium and use it like a visitor.

| Folder | What answers the page |
|---|---|
| `server/` | The real backend from this repository, started by `start.mjs` on port 8123 with an empty database in `node_modules/.cache`. It never opens `.data`, sends no SMS and makes no calls. |
| `mocked/` | The same backend, but single answers are replaced in the browser, to see what the page does when something breaks. |

## First time

```
npm ci
npx playwright install chromium-headless-shell
```

The backend needs a Python with the packages of `requirements.txt`. `start-local.ps1` makes one. To use another, put its path in `HYDROLENS_PYTHON`.

## Run

```
npm run test:e2e                          # builds the site, then runs everything
npm run test:e2e -- --project=mocked      # one folder
npm run test:e2e -- journeys              # one file
npm run test:e2e:headed                   # with a visible window
npm run test:e2e:debug                    # step by step
```

| Setting | Meaning |
|---|---|
| `E2E_PORT` | another port, if 8123 is taken |
| `E2E_SOFTWARE_GL=1` | draw without a graphics card. Needed on most CI machines, and several times slower. |
| `HYDROLENS_PYTHON` | the Python that starts the backend |

A failed test leaves a screenshot and a trace in `node_modules/.cache/e2e`.

Every test also fails when the page writes an error to the console, throws an exception or gets a 5xx answer that the test did not announce in `trouble.expected`.
