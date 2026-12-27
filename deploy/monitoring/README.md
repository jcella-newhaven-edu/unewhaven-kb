# Uptime monitoring

Nothing in the stack alerts anyone when the knowledge base goes down. Docker restarts a container that exits (`restart: unless-stopped`), but not one that only reports unhealthy, and nothing watches the proxy, the certificate or the host. This page lists what to monitor, then how to set it up.

Monitoring is decided: production uses [Uptime Kuma](https://github.com/louislam/uptime-kuma), with alerts posted to a Microsoft Teams channel. Run it **off the app host**, ideally somewhere that reaches the site the way readers do, through the public hostname and the production reverse proxy, so it notices when the host, Docker, the proxy or the network fails, not only the app.

The production hostname is `kb.newhaven.edu`. Dev is internal-only; monitor it too only if someone wants alerts for it.

## What to monitor

| Check | Request | Healthy when | Interval | Alert after |
| --- | --- | --- | --- | --- |
| App and database | `GET https://kb.newhaven.edu/api/health` | Status `200` and the body contains `"ok"` | 60 seconds, 10-second timeout | 3 failures in a row (about 3 minutes) |
| Home page | `GET https://kb.newhaven.edu/` | Status `200` and the page contains `Find your IT answers.` | 5 minutes | 2 failures in a row |
| One known article | `GET https://kb.newhaven.edu/articles/<slug>` | Status `200` and the page contains a phrase from that article's body | 5 minutes | 2 failures in a row |
| TLS certificate | The same HTTPS monitors | Certificate valid for more than 21 days | Daily, with the monitors above | 21, 14 and 7 days before expiry |
| Admin sign-in page | `GET https://kb.newhaven.edu/admin` | Status `200` and the page contains `Sign in with Microsoft` | 15 minutes | 2 failures in a row |

Notes on each check:

- **`/api/health`** runs `SELECT 1` against PostgreSQL on every request and returns `200` with `{"status":"ok"}` when PostgreSQL answers within 2 seconds, or `503` with `{"status":"unavailable"}` when it does not. The body never includes the version, build or error details. A `502` or `504` comes from the reverse proxy (Nginx Proxy Manager, if production uses it) and means the app container is down or unreachable. The app logs each failure as `Health check failed.` (see [Server logs](../../README.md#server-logs)).
- **Home page:** the keyword is the heading in `app/page.tsx`. If someone changes that heading, change the keyword too. A keyword check catches a page that returns `200` but renders an error or an empty shell.
- **Known article:** choose a published article that is unlikely to be renamed or unpublished, and a phrase from its body, not its title. The check then fails if the database is empty or content stopped rendering, which the health check does not notice. If the article is renamed, its old URL redirects with `308` and the monitor follows it; update the monitor anyway. Tell the editors which article it is.
- **TLS certificate:** if production uses Nginx Proxy Manager with a Let's Encrypt certificate, Nginx Proxy Manager renews it automatically, so a certificate with 21 days left means renewal has been failing for a while. If the certificate comes from somewhere else, use the same thresholds.
- **Admin sign-in page:** signed out, `/admin` returns `200` with a **Sign in with Microsoft** link. If sign-in is not configured, it shows "Administration is unavailable" instead, and the keyword check fails. Optionally, also monitor `GET https://kb.newhaven.edu/api/admin/auth/login` without following redirects, accepting `300`–`399`: it returns `303` to Microsoft when sign-in can start, though a `303` back to `/admin?error=sign-in` looks the same to the monitor, so it adds little. Keep that check to every 30 minutes or less often, since the rate limits allow 10 sign-in starts a minute per address. Those limits are set in the reverse proxy, not the app (see [Rate limits](../../README.md#rate-limits)), so production's proxy must reproduce them, whether or not it is Nginx Proxy Manager.
- Don't monitor `/api/search` or the search page: automated searches would add noise to search insights.

## Set up Uptime Kuma

Uptime Kuma is a self-hosted monitor with a web interface, HTTP keyword checks, certificate expiry warnings, and Microsoft Teams and email notifications.

1. On a host other than the app host, start it with a volume for its data. Use version 2, the `:2` image below: its **Microsoft Teams** notification sends an Adaptive Card, which Teams Workflows webhooks accept, while 1.23.x's sends the older MessageCard format, which was reported failing with them (see step 2). Check the project's README for the current major version tag, and stay on 2 until 3.0 is stable (it was in beta in December 2026).

   ```bash
   docker run -d --name uptime-kuma --restart unless-stopped \
     -p 127.0.0.1:3001:3001 -v uptime-kuma:/app/data \
     louislam/uptime-kuma:2
   ```

   Open `http://127.0.0.1:3001` on that host (or put it behind its own proxy host with HTTPS and restricted access) and create the admin account.

2. Add a notification (**Settings → Notifications → Setup Notification**):
   - **Microsoft Teams:** Microsoft retired Office 365 connectors in Teams, including connector-based incoming webhooks, in May 2026, and they no longer work. Use a Teams Workflows webhook instead:
     1. In the Teams channel that should get the alerts, create a workflow with the Workflows app from the template **Post to a channel when a webhook request is received**, or build one on the **When a Teams webhook request is received** trigger.
     2. Copy the URL shown on the workflow's trigger card and paste it into Uptime Kuma's **Microsoft Teams** notification. Uptime Kuma 2.0 and later send an Adaptive Card, which the workflow posts to the channel. Uptime Kuma 1.23.x sends the older MessageCard format, which was reported failing with this template ([uptime-kuma#4922](https://github.com/louislam/uptime-kuma/issues/4922)), so use version 2. Don't use Uptime Kuma's generic **Webhook** notification for Teams: its default body isn't a Teams card.
     3. Add a co-owner to the workflow, such as a teammate, or create it with a team or service account. A workflow belongs to the people who own it, not to the team or channel, so with no co-owner the alerts stop when its creator leaves.
     4. Alerts appear in the channel from the Workflows app, not under Uptime Kuma's name or icon.

     A workflow URL that contains `logic.azure.com` stopped working on November 30, 2025. If an older workflow has one, open the workflow, copy the URL now shown on its trigger card, and replace the old URL in Uptime Kuma.
   - **Email (SMTP):** use a mail relay the university allows for automated mail, and send to a team mailbox or distribution list rather than one person.

   Send a test notification from each before relying on it.

3. Under **Settings → Notifications**, set **TLS Certificate Expiry** to 21, 14 and 7 days.

4. Add one monitor per row of the table (**Add New Monitor**):
   - `/api/health`: type **HTTP(s) - Keyword**, keyword `ok`, heartbeat interval 60, retries 2, request timeout 10, and **Certificate Expiry Notification** turned on.
   - Home page and the known article: type **HTTP(s) - Keyword** with the keywords above, heartbeat interval 300, retries 1.
   - Admin sign-in page: type **HTTP(s) - Keyword**, keyword `Sign in with Microsoft`, heartbeat interval 900, retries 1.
   - Attach the notification to each monitor.

5. Stop the app briefly on dev, or point a test monitor at a path that returns `404`, to confirm an alert arrives.

Uptime Kuma also offers status pages. Keep any status page private unless the team decides to publish one.

## Later: watching backups

Backups are deferred (see [Open items](../RUNBOOK.md#open-items)). When a backup job exists, add an Uptime Kuma **Push** monitor: Uptime Kuma gives a URL, the backup job requests it after each successful run (for example `curl -fsS "$PUSH_URL"` as its last step), and Uptime Kuma alerts when no push arrives within the interval, such as 25 hours for a daily backup. That catches a backup that silently stopped running, which an HTTP check cannot.
