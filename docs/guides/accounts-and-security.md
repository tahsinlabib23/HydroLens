# Accounts and security

Visitors need no account. Officials log in under **Official Follow-up**. Only an admin can make accounts; there is no sign-up.

## First admin

On the computer that runs the app, in the project folder:

```powershell
.\.venv\Scripts\python.exe scripts\manage_accounts.py add-admin
```

It asks for a login name, a full name and a password you choose (nothing shows while you type). After that, add everyone else
on the site: Official Follow-up > Accounts. The site shows a temporary password once; the person must replace it at the first login.

Lost admin password: `manage_accounts.py reset NAME`. List of accounts: `manage_accounts.py list`.

## Who can do what

| | Visitor | Field inspector | Reviewer | Admin |
|---|---|---|---|---|
| Maps, warnings, rain, assistant, satellite check, send a report | yes | yes | yes | yes |
| See cases, case files and the activity record | | yes | yes | yes |
| Open a case, write a note, mark as field checked | | yes | yes | yes |
| See names, notes and photos of unchecked reports | | yes | yes | yes |
| Assign, close and reopen cases; check or hide reports; watch zones; label and measurement imports; rain and NISAR downloads | | | yes | yes |
| Enter field visits from the check sheets | | yes | yes | yes |
| Accounts, legal baselines, sending SMS and calls, model training from the page | | | | yes |

The server checks the role on every request (`rbac.needs(...)`). The old shared `API_ADMIN_TOKEN` is no longer used and can be
deleted from `.env`.

## How it is protected

- Passwords: salted scrypt hashes. Login tokens: only a SHA-256 hash is stored. Neither can be read back from the database.
- Login cookie: not readable by scripts, not sent from other websites, HTTPS only once the site has HTTPS. A login ends after
  12 hours without use or 7 days. Blocking an account, or a new password, ends its logins at once.
- Wrong logins: 6 per name from one address, 30 per address and 60 per name from everywhere, per 15 minutes.
- Changes sent from another website are refused.
- Every login, account change, case step and report check is recorded with the account in `audit_logs`.
- Scanned places: a place scanned by a visitor is shown only in their browser, under its automatic name, until a reviewer approves
  it in Official Follow-up > Scanned places. Only listed places are checked every week. Reviewers can also remove them and put them back.
- Citizen reports: visitors see type, place and date. Note and photo appear after a reviewer has checked the report; the name never.
  Photos are saved again as plain pictures, without the hidden place and phone details. Only the sender can add the photo, once.
- Limits (`canalwatchai/security.py`): 10 satellite checks an hour per visitor and 4 at a time for the site, 20 reports an hour
  per visitor and 300 a day for the site, 600 API requests a minute. Assistant: 8 questions a minute and 30 a day per visitor,
  `ASSISTANT_DAILY_LIMIT` for the site.
- Browser rules (Content-Security-Policy and others) stop outside scripts and stop other sites from showing this one in a frame.
  The interactive API pages were removed because they load scripts from another company; `/openapi.json` still lists the API.

`tests/test_security.py` tries to break each of these. It also fails if a new endpoint changes something without a login, unless
the endpoint is added to its list on purpose.

## Before the site goes online

The steps, files and commands are in `going-online.md`. `python scripts/check_online_ready.py https://...` checks most of this list.

1. Move to PostgreSQL with `scripts/copy_database.py`, which compares the row counts. The app and this script have been run only on
   SQLite so far, so try it on the server before you announce the site.
2. Put a web server with HTTPS in front (`docker-compose.https.yml` and `Caddyfile` are ready). It must pass on the original `Host` header. Set
   `PUBLIC_BASE_URL=https://...`.
3. Pass on the visitor's real address. Uvicorn believes `X-Forwarded-For` only from 127.0.0.1; if the web server runs elsewhere
   (in Docker, for example), start uvicorn with `--forwarded-allow-ips` and that server's address only. Otherwise all visitors
   share one limit.
4. Run one app process. The limits are counted in its memory.
5. Set `PRIVACY_CONTACT` in `.env`: the privacy page shows it. Also decide how long reports are kept: with `REPORT_KEEP_MONTHS=24`,
   for example, the weekly update removes the name, note and photo of reports older than 24 months (not while a case opened from
   the report is active). The type, place and date stay. Older database backups still hold the details until you delete them.
6. Keep a backup on another disk, and ask someone else to test the security.
7. HydroSHEDS licence resolved for public hosting: HydroRIVERS and HydroBASINS have been removed from `bangladesh-basemap`, `/legacy`, `/api/v1/reference/hydrorivers*`, `/api/v1/reference/hydrobasins*`, and the CEGIS 2026 corridor geometry (now built from OpenStreetMap main-stem rivers, ODbL 1.0, clipped to geoBoundaries ADM3, CC BY 3.0 IGO). Raw local archives under `.data/reference/hydrorivers/` and `.data/reference/hydrobasins/` remain on disk only and are not served.
