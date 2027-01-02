# Going online, step by step

Nothing here has been done yet. The site runs only on your computer until you decide otherwise.
**Not tested:** this computer has no Docker and no PostgreSQL, so the files below have been written and read through, not run.
Expect to fix small things on the first try. Do it with someone who has run a Linux server before.

## What you need

1. A Linux server with Docker. The app itself used about 250 MB of memory in a light test; satellite checks, PostgreSQL and the
   worker need much more, so start with at least 4 GB. Disk: the size of the `.data` folder (right-click > Properties) plus 20 GB.
2. A site name (domain) that points to the server.
3. An e-mail or phone number for privacy questions, and someone who answers it.

Servers and names usually cost money every month. Ask first whether a university, an NGO partner or a government office can host
it for free. Do not pay for anything before you have a partner who will use the site.

## Steps

1. On your computer: make your own admin account (`accounts-and-security.md`), stop the site, then
   `python scripts/backup_db.py` and `python scripts/copy_database.py --check`. The check must find no problems.
2. Put the project and the `.data` folder on the server. Do not put `.env` in e-mail or chat.
3. On the server, write `.env` with a new long `POSTGRES_PASSWORD` (letters and digits only), `SITE_DOMAIN=hydrolens.example.org` and
   `PRIVACY_CONTACT=...`. Add `VERTEX_API_KEY` only if the chat helper should be public: every question can cost money
   (`ASSISTANT_DAILY_LIMIT`).
4. Start only the database, and fill the app's data folder and database:

   ```bash
   alias hl="docker compose -f docker-compose.prod.yml -f docker-compose.https.yml"
   hl up -d postgis
   hl run --rm -v "$PWD/.data:/old:ro" canalwatchai cp -a /old/. /app/.data/
   hl run --rm canalwatchai sh -c 'TARGET_DATABASE_URL="$DATABASE_URL" python scripts/copy_database.py --from sqlite:////app/.data/canalwatch.db'
   ```

   The last command must end with "every table has the same number of rows".
5. Start everything: `hl up -d --build`. Caddy gets the HTTPS certificate by itself; ports 80 and 443 must be open. No other port
   should be reachable from the internet.
6. Check: `hl run --rm canalwatchai python scripts/check_online_ready.py https://hydrolens.example.org`. Fix every "TO FIX".
7. By hand, on a phone: log in, search your union, use "Use where I am now" and "Share as a picture" (both need HTTPS), send a test
   report and hide it, print a check sheet.
8. Make a weekly backup on the server and copy it to another machine. On Windows the weekly job does this; on the server add
   `scripts/yearly_refresh.py` (weekly) and `scripts/score_forecast_log.py --issue` (daily) to cron.
9. Ask someone else to test the security before you announce the address.

To undo: `hl down` stops the site and keeps the data. The copy on your computer is not changed by any of these steps.
