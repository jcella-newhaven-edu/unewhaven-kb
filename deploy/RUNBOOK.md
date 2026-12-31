# Production runbook

How to deploy the knowledge base to production for the first time, deploy later releases, roll back, rotate the Microsoft Entra client secret, and upgrade PostgreSQL. The [README](../README.md) explains each setting in detail; this file is the checklist.

Production runs on its own Docker host, separate from dev, at `kb.newhaven.edu`, behind its own Nginx Proxy Manager instance on that host, separate from dev's ([step 4](#4-reverse-proxy)). The commands below use the project name `unewhaven-kb-prod` and the environment file `.env.prod`. Run the commands from a checkout of the release on the production host, in a shell without exported database or port settings (Compose gives shell variables precedence over the environment file).

## First production deployment

### 1. Microsoft Entra app registration

Use a separate app registration for production, so dev's client secret and role assignments cannot sign anyone in to production.

1. In the Microsoft Entra admin center, open **App registrations → New registration**. Choose **Accounts in this organizational directory only (single tenant)**.
2. Under **Authentication**, add a **Web** redirect URI: `https://kb.newhaven.edu/api/admin/auth/callback`. It must match `ADMIN_ORIGIN` exactly, including `https` and no trailing path.
3. Under **App roles**, create three roles with **Users/Groups** as the allowed member type:

   | Display name (suggested) | Value | Who gets it |
   | --- | --- | --- |
   | Administrator | `KB.Admin` | People who manage the knowledge base. Admins can also move articles to the trash, restore them or delete them permanently, delete topics, and see users and article attribution. |
   | Editor | `KB.Editor` | Staff who write content and publish it. Editors can create and edit articles and topics, change article URLs, save drafts, publish and unpublish, and publish or return student workers' submissions, but cannot delete anything. |
   | Student worker | `KB.StudentWorker` | Student workers. They can write and edit drafts and submit them for review, but an editor or administrator publishes them. |

   The values must be exactly `KB.Admin`, `KB.Editor` and `KB.StudentWorker`. Display names and descriptions can be anything. Someone assigned more than one role gets the one with the most access.
4. Under **Certificates & secrets**, create a client secret. Copy its **Value** (not its ID) into `ENTRA_CLIENT_SECRET`, and **write down the expiry date** where the team will see it, such as a shared calendar reminder a month before. See [Rotating the Entra client secret](#rotating-the-entra-client-secret).
5. In **Enterprise applications**, open the same application, then **Users and groups → Add user/group**, and assign each person or group one role. Assigning groups needs Microsoft Entra ID P1 or P2; without it, assign people individually. Someone signed in without any of the three roles gets "access denied". Optionally set **Properties → Assignment required?** to **Yes** so only assigned people can start sign-in at all.
6. Copy the **Directory (tenant) ID** and **Application (client) ID** from the registration's overview.

### 2. Docker host and environment file

1. Install Docker Engine with the Compose plugin on the production host, clone the repository with full history (`git clone` without `--depth`, so the build number is the commit count), and check out the release on `main`.
2. Create the shared proxy network once: `docker network create proxy`.
3. Create `.env.prod` next to `compose.yaml`, readable only by the deploying account (`chmod 600 .env.prod`), and keep it out of version control. Use a new, long, random database password. Set the raw password in `POSTGRES_PASSWORD` and percent-encode reserved URL characters in the password part of `DATABASE_URL`.

   ```dotenv
   POSTGRES_DB=knowledge_base_prod
   POSTGRES_USER=kb_prod
   POSTGRES_PASSWORD='replace-with-prod-password'
   DATABASE_URL='postgresql://kb_prod:replace-with-prod-password@unewhaven-kb-db:5432/knowledge_base_prod'
   POSTGRES_SEED_FILE=./db/prod-seed.sql
   ADMIN_ORIGIN=https://kb.newhaven.edu
   ENTRA_TENANT_ID=replace-with-tenant-id
   ENTRA_CLIENT_ID=replace-with-client-id
   ENTRA_CLIENT_SECRET='replace-with-client-secret'
   ```

   `POSTGRES_SEED_FILE=./db/prod-seed.sql` matters: without it a new volume gets the dev sample topic and article. The production seed is empty, and content arrives in step 5. Optionally set `APP_MEMORY_LIMIT`, `APP_CPUS`, `DB_MEMORY_LIMIT` and `DB_CPUS` (each defaults to `1g` or `1.0`); keep the CPU values at or below the host's CPU count.

### 3. Build and start

```bash
docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait
docker compose --env-file .env.prod -p unewhaven-kb-prod ps
```

The first start creates two volumes: `unewhaven-kb-prod_postgres-19-data` for the database and `unewhaven-kb-prod_article-images` for uploaded images' files, whose records are in the database. It initializes the database volume: the schema, any migrations, then the empty seed. If initialization fails, PostgreSQL leaves a partly initialized volume. With no data in it yet, remove both with `docker compose --env-file .env.prod -p unewhaven-kb-prod down --volumes`, fix the cause, and start again. Never run `down --volumes` once production has content: it deletes the images too.

The app logs `Checked the article image store.` once it has started, with `"directory":"/app/data/article-images"` and `"writable":true`. If it logs `The article image store can't be written to.` and `"writable":false` instead, the volume isn't writable by the app's `node` user, and uploads will fail until it is.

Upload a small image in the editor (it needn't be saved) to check that sharp, the image library, works on this host. If the upload fails and the log shows `Article image processing failed.` with `Could not load the "sharp" module` or `require v2 microarchitecture`, the host's CPU doesn't offer x86-64-v2 (SSE4.2 and POPCNT), which sharp's prebuilt Linux x64 binaries need. Every server CPU of the last decade has it, but a virtual machine shows only the CPU type it is set to: set the VM's CPU type to `host` or `x86-64-v2` (or later), not Proxmox's older `kvm64` or `qemu64` default, or raise a VMware cluster's EVC baseline. The rest of the site keeps working meanwhile.

### 4. Reverse proxy

Production uses its own Nginx Proxy Manager instance on the production host. It must serve `kb.newhaven.edu` over HTTPS with HSTS, forward requests to `unewhaven-kb-prod-app:3000` with the public host and protocol, and apply the per-client rate limits in the README's [Rate limits](../README.md#rate-limits) before content is loaded in step 5. The app does not rate-limit requests itself, so a proxy host without those limits leaves sign-in, search and every form post unlimited. It is a separate instance from dev's, so it needs its own copy of the rate-limit zones from `deploy/nginx-proxy-manager`:

1. Attach Nginx Proxy Manager to the `proxy` network. Set `NPM_CONTAINER` to the name of production's Nginx Proxy Manager container (see `docker ps`); the commands in step 2 and step 6 use it.
2. Add `deploy/nginx-proxy-manager/http_top.conf` to `/data/nginx/custom/http_top.conf` in its container, then run `nginx -t` and `nginx -s reload`, as in steps 1 and 2 of the README's [Rate limits](../README.md#rate-limits). Do this **before** step 5 below: a proxy host whose Advanced settings refer to missing zones goes offline. The same order applies when a release changes the zones, as the one adding article view counts did (the new `kb_views` zone and the changed `kb_write_client` map): update `http_top.conf` and reload first, then paste the new `advanced.conf`.
3. Create the proxy host for `kb.newhaven.edu`: scheme `http`, forward host `unewhaven-kb-prod-app`, port `3000`.
4. In its **SSL** tab, request or select the certificate, turn on **Force SSL**, and once HTTPS works, turn on **HSTS Enabled**. Leave **HSTS Subdomains** off unless every subdomain of the host serves HTTPS. Browsers remember HSTS, so a host that later drops HTTPS stays unreachable for them until the HSTS time runs out.
5. In its **Advanced** tab, paste `deploy/nginx-proxy-manager/advanced.conf`. If a load balancer or CDN sits in front of Nginx Proxy Manager, replace the `set_real_ip_from` line with its addresses.
6. Check from inside the proxy: `docker exec "$NPM_CONTAINER" curl --fail --max-time 5 http://unewhaven-kb-prod-app:3000/api/health` should print `{"status":"ok"}`.

The proxy host must also allow requests of at least 32 MiB to `/api/admin/content-transfer` and 6 MiB to `/api/admin/article-images`, so raise any lower request size limit for those paths (a proxy that refuses a large import answers `413`). Nginx Proxy Manager waits 60 seconds for a response by default, so if a large import or export times out at the proxy, raise `proxy_read_timeout` for `/api/admin/content-transfer`. The README's [Bulk import and export](../README.md#bulk-import-and-export) and [Microsoft sign-in and database setup](../README.md#microsoft-sign-in-and-database-setup) describe both limits.

### 5. Check sign-in and load content

1. Open `https://kb.newhaven.edu/admin` and sign in with an account that has `KB.Admin`. The version line at the end of the admin page should show the release you deployed.
2. On dev, sign in with an account that has `KB.Admin` (import and export are for administrators only), open **Admin → Import / Export** and export **All content**. It includes topics, articles (published and unpublished), their images, old-URL redirects, the **Getting started** groups and the search synonym groups. It leaves out working drafts of published articles, revision history, review owners and dates, student workers' review requests, service alerts, and view and feedback counts. So publish or discard working drafts on dev first, then after the import set review owners again on production. A new production database starts with only what the schema adds: the **Students** getting started link and the two built-in synonym groups. The import adds dev's other groups. In the default **Skip existing content** mode those three stay as production has them, and a synonym group of dev's that can't be told apart from another isn't added either: the preview just counts it as skipped. If dev changed any of them, preview with **Update existing content** instead, which takes dev's version and names any synonym group it can't match, or change them by hand afterwards on **Admin → Getting started** and **Admin → Search synonyms**.
3. On production, still signed in with `KB.Admin`, open **Admin → Import / Export**, choose the file, preview it, and apply. If the proxy answers `413`, raise its request size limit to 32 MiB for `/api/admin/content-transfer`, as the README's [Bulk import and export](../README.md#bulk-import-and-export) describes.
4. Open the home page signed out and check a few articles, search, and an image.

### 6. Before announcing

- Read [Open items](#open-items): production has **no backups** yet, and they must cover both volumes.
- Set up uptime monitoring with Uptime Kuma and Teams alerts, following [monitoring/README.md](monitoring/README.md).
- Put the client secret's expiry date in the team calendar.
- Paste a guide's link into a Teams chat and an Outlook email and check each preview card shows the guide's title, summary and the share image, which they fetch from `https://kb.newhaven.edu/opengraph-image` without signing in. If Outlook shows no card, find its preview request's user agent in the proxy's access log and see the README's [Link previews and structured data](../README.md#link-previews-and-structured-data) on adding it to `htmlLimitedBots`.
- Check that Google gets an article's preview tags and canonical link in `<head>`: `curl -s -A 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' https://kb.newhaven.edu/articles/<slug> | perl -0777 -ne 'print $1 if m#(.*?)</head>#s' | grep -o -e 'property="og:type"' -e 'rel="canonical"' | sort -u | wc -l` prints `2`. The same command with a browser's user agent, such as `-A 'Mozilla/5.0'`, prints `0`, because browsers get the tags streamed later in the page. Optionally run the guide's address through Google's [Rich Results Test](https://search.google.com/test/rich-results) to check its breadcrumb and article data. Previews only work once the site is reachable from the internet; see the README's [Link previews and structured data](../README.md#link-previews-and-structured-data).
- Have the University's accessibility office sign off the accessibility statement (see [Open items](#open-items)).

## Routine deploy

1. Read the release's `CHANGELOG.md` entry, and check whether it adds files to `db/migrations`.
2. Optionally, on dev or production, export **All content** from the admin area, signed in as an administrator. It is not a backup, but it keeps the published content if something goes wrong.
3. Tag the running app image so you can return to it quickly:

   ```bash
   docker tag unewhaven-kb-prod-nextjs:latest unewhaven-kb-prod-nextjs:rollback
   ```

4. Check out the new release on `main` (`git fetch && git checkout <commit-or-tag>`; keep the full history).
5. If the release adds migrations, rebuild the database image and apply them to the existing volume before starting the new app. Migrations can run more than once and do nothing when there are none:

   ```bash
   docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait unewhaven-kb-db
   (
     set -e
     for migration in $(find db/migrations -maxdepth 1 -name '*.sql' | LC_ALL=C sort); do
       docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
         sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$migration"
     done
   )
   ```

   Migration `019-article-review-requests.sql` adds the student worker role: it replaces the role checks on `admin_accounts`, `admin_sessions` and `audit_events` so they accept `student_worker`, adds the `article_review_requests` table and adds a `sole_editor_id` column to `article_working_drafts`. Nothing is rewritten, so it runs in a moment, and running it again does nothing. Add the app role afterwards, as [Adding the student worker role](#adding-the-student-worker-role) describes.

   Migration `020-article-keywords.sql` rewrites the `articles` table once, to add search keywords to the search index, and holds a lock on it while it runs, so pages that read articles wait for it. In a test with 2,000 articles it took under a second. Running it again does nothing. It also creates `search_synonym_groups` with the two synonym groups the app had built in (Wi-Fi and multi-factor authentication); after that, administrators manage them on **Admin → Search synonyms**.

   Migration `021-related-guides.sql` adds the `article_related_guides` table, a `related_slugs` column to `article_working_drafts` and `article_revisions`, and a trigger on `articles` that keeps those columns current when an article is renamed or deleted. Adding a column with a constant default doesn't rewrite the tables, so it runs in a moment. Running it again does nothing.

   Migration `022-article-views.sql` adds the empty `article_view_daily` table for anonymous view counts. It runs in a moment, and running it again does nothing. The release that adds it also adds a rate-limit zone for `/api/article-views` and changes the `kb_write_client` map: update `http_top.conf` on each Nginx Proxy Manager instance and reload before pasting the new `advanced.conf`, as in [step 4](#4-reverse-proxy) and the README's [Rate limits](../README.md#rate-limits). Until then the view requests count against the limit on other posts, which works but can let busy campus readers use up the limit that admin saves from the same address need.

   Migration `023-getting-started.sql` adds the `getting_started_groups` and `getting_started_items` tables for the public **Getting started** page and lets the audit log record changes to them. When it creates the groups table it adds one published group, **Students**, a link to `https://studentsupport.newhaven.edu/newstudent/`. It runs in a moment. Running it again does nothing, and doesn't bring back the **Students** link if an administrator deleted it. After the deploy, an editor or administrator can add a **Faculty and staff** page under **Admin → Getting started**; nothing is added for them automatically.

   Migration `024-article-audience.sql` adds an `audience` column to `articles`, `article_working_drafts` and `article_revisions`, with a check that it is `everyone`, `students` or `faculty_staff`. Every existing article, working draft and revision gets `everyone`, so the site looks the same until an editor labels a guide. Adding a column with a constant default doesn't rewrite the tables, so it runs in a moment. Running it again does nothing. The labels are not access control: every guide stays public.

6. Build and start the new version, then check it:

   ```bash
   docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait
   docker compose --env-file .env.prod -p unewhaven-kb-prod logs --tail 80 nextjs
   ```

   Sign in and confirm the version line shows the new version. Look for `"level":"error"` lines in the log; each `Request failed.` line names the route and the digest that readers see as **Reference** on the error page, and an `Admin sign-in is off: …` line names a sign-in variable in `.env.prod` that is missing or invalid.

   Each start logs one `Checked the article image store.` line. On the first start of 0.7.0 or later, the app moves images uploaded before 0.7.0 from the database to the `article-images` volume, a batch at a time, and the line's `moved` says how many. `"movingDone":true` means none are left in the database. Images still waiting are served from the database, so the site works during the move. If it says `false`, look for an error line just before it; the move carries on after the next upload or restart. The upgrade to 0.7.0 needs its migration (`018-article-image-files.sql`) applied in step 5 first.

## Rollback

Roll back the app, not the database.

- **Quick, with the image tagged in step 3 of the routine deploy:**

  ```bash
  docker tag unewhaven-kb-prod-nextjs:rollback unewhaven-kb-prod-nextjs:latest
  docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --no-build --force-recreate --wait nextjs
  ```

- **From source:** check out the previous release's commit or tag and run `docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait nextjs`.

Database changes are forward-only: migrations have no "down" scripts, and the rollback leaves the schema as the new release left it. A release before migration `019` has no student worker role: student workers get access denied at sign-in, and a session one already has only sends them back to `/admin` until it expires, so delete those sessions when you roll back:

```bash
docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
  sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
DELETE FROM admin_sessions WHERE role = 'student_worker';
SQL
```

That release also doesn't maintain review requests or `sole_editor_id`, so publishing or saving an article there leaves a submission marked **Awaiting review**, and leaves a working draft named as one student worker's alone, who could then discard edits others made. After rolling forward again, end the submissions whose changes were published meanwhile, and clear `sole_editor_id` on working drafts saved since the rollback (replace the time with when you rolled back):

```bash
docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
  sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
-- A published article without a working draft has no changes waiting: they're live.
DELETE FROM article_review_requests r USING articles a
 WHERE a.slug = r.article_slug AND a.published
   AND NOT EXISTS (SELECT 1 FROM article_working_drafts d WHERE d.article_slug = r.article_slug);
UPDATE article_working_drafts SET sole_editor_id = NULL WHERE updated >= '2026-01-01 09:00 America/New_York';
SQL
```

Then check the **Awaiting review** tab for articles edited during the rollback: a submission on an unpublished article stays, and its reviewer sees the latest saved version, including anyone else's edits. A release before migration `020` ignores search keywords and the synonym groups table and searches with its two built-in groups; the keywords stay in the database for when the newer release returns, but a working draft that release saves has none, so check the keywords of articles edited meanwhile. A release before migration `021` doesn't show related guides and keeps the ones chosen in the database; publishing a working draft there leaves the live article's related guides as they were, and a working draft it saves has none, so check the related guides of articles edited meanwhile. A release before migration `022` doesn't count article views; the counts already in `article_view_daily` stay for when the newer release returns. A release before migration `023` has no **Getting started** page; the groups stay in the database for when the newer release returns. Its **Activity** page shows getting started events by their action name, such as `getting_started.moved`. A release before migration `024` shows no audience labels or filters and keeps the audiences in the database for when the newer release returns, so nothing needs undoing. Publishing a working draft there leaves the live article's audience as it was, and a new working draft, revision, article or imported article it saves gets `everyone`, the column's default, so check the audience of articles edited meanwhile. Migrations should only add things, so the previous app keeps working with the newer schema. A release whose migration removes or changes something the previous version uses must say so in `CHANGELOG.md`; rolling it back would need a database restore, which is not possible until backups exist (see [Open items](#open-items)).

**Rolling back from 0.7.0 or later to 0.6.x breaks every uploaded image.** Releases before 0.7.0 read image bytes from the database. Once 0.7.0 has started, it has moved them to the `article-images` volume and cleared them from the database, and images uploaded since then were never in it, so an older release shows every uploaded image as missing. Text, search and sign-in keep working. Fix forward instead, or, if the older release is needed, first copy each file back into `article_images.content`, which there is no script for.

## Rotating the Entra client secret

Do this before the expiry date you wrote down. An expired secret stops all admin sign-in; the public site keeps working. The app then logs `Could not finish admin sign-in.` with `AADSTS7000222` in `errorDescription` (see [Server logs](../README.md#server-logs)).

1. In the app registration, open **Certificates & secrets** and create a new client secret. Note its expiry date.
2. Replace `ENTRA_CLIENT_SECRET` in `.env.prod` with the new value.
3. Recreate the app container so it reads the new value: `docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --wait nextjs`.
4. Sign in to `/admin` to confirm it works. Sign-ins in progress during the change fail once and need to be started again; existing sessions are not affected.
5. Delete the old secret in the app registration, and update the calendar reminder with the new expiry date.

## Adding the student worker role

Releases from the one that added student workers recognise a third app role, `KB.StudentWorker`. An app registration made before then has only `KB.Admin` and `KB.Editor`. Do this on each stack's app registration (dev and production), after the release's migration (`019-article-review-requests.sql`) has been applied in [Routine deploy](#routine-deploy) step 5:

1. In the Microsoft Entra admin center, open **App registrations**, the knowledge base's registration, then **App roles → Create app role**.
2. Enter display name **Student worker**, allowed member types **Users/Groups**, value `KB.StudentWorker` (exactly), and a description such as "Writes drafts and submits them for review". Keep **Do you want to enable this app role?** checked, and apply.
3. In **Enterprise applications**, open the same application, then **Users and groups → Add user/group**, choose the student workers (or a group of them), select the **Student worker** role, and assign.
4. Remove the `KB.Editor` assignment of anyone who should now be a student worker: someone with both roles gets the editor's. If they are the review owner of any articles (the **Owner** filter on the **Articles** dashboard), give those to an editor or administrator: a student worker can't mark an article reviewed, and new review owners must be editors or administrators. The change takes effect at their next sign-in, and **Admin → Activity** records it as a role change. To make it take effect at once, end their sessions as in [Removing an editor](#removing-an-editor).
5. Sign in as a student worker to check: the admin menu shows "Student worker" under its links, only **Articles** is in it, and the editor's button reads **Submit for review**.

Until the role is created and assigned, nothing changes for anyone: there are just no student workers.

## Removing an editor

Remove the person's role assignment in the enterprise application. They can no longer sign in, but a session they already have lasts up to an hour. To end it at once, delete their sessions (replace the email address):

```bash
docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
  sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
DELETE FROM admin_sessions s USING admin_accounts a
 WHERE s.account_id = a.id AND lower(a.email) = lower('person@example.edu');
SQL
```

Their articles stay, and the audit log keeps their name. To review what they changed, open **Admin → Activity** and filter by the person. Editors can't delete articles; if an administrator removed one by mistake, restore it from **Admin → Trash** within 30 days.

## PostgreSQL major upgrade

`db/Dockerfile` pins PostgreSQL 19, and a new major version cannot open the old data directory. This is an outline; rehearse it on dev first.

1. Announce a pause in editing, and export **All content** from the admin area as an extra copy of the content.
2. Dump the whole database from the running stack:

   ```bash
   docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
     sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > kb-prod-before-upgrade.dump
   ```

3. In a branch, change the `FROM` line in `db/Dockerfile` to the new major version and its digest (CI's smoke test reads the image from that line, so nothing else needs the digest), and rename the `postgres-19-data` volume in `compose.yaml`, such as to `postgres-20-data`, so the new version starts on a new, empty volume. Leave the `article-images` volume as it is: image files don't depend on the PostgreSQL version. Let CI pass.
4. Deploy that branch. The new volume initializes with the schema, migrations and the empty production seed. The app shows every image as missing until the restore in the next step, and leaves the files on the `article-images` volume alone while the database has no images (it logs `Skipped sweeping the article image store`).
5. Restore the dump over it. `--clean --if-exists` replaces what initialization created with the dumped objects and data:

   ```bash
   docker compose --env-file .env.prod -p unewhaven-kb-prod exec -T unewhaven-kb-db \
     sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error' < kb-prod-before-upgrade.dump
   ```

6. Restart the app, sign in, and check content, search and images. Keep the old volume and the dump until you are sure, then remove the old volume with `docker volume rm unewhaven-kb-prod_postgres-19-data`.

## Open items

- **Backups: none yet.** Backups are deferred. Until they exist, losing the production volumes or host loses every article, image, revision, account and search insight. A backup needs **both** volumes, `unewhaven-kb-prod_postgres-19-data` (or a `pg_dump`) and `unewhaven-kb-prod_article-images`, taken together: the database holds each image's record and the image volume its file, so a database copy newer than the image copy has images whose files are missing. The admin JSON export is **not** a backup: it leaves out working drafts, revision history, review owners and dates, review requests, accounts, search insights, service alerts, and view and feedback counts, and it is taken by hand. Decide where encrypted copies can be stored off the host before production holds content people depend on.
- **Uptime monitoring: decided, not set up yet.** Production will use Uptime Kuma, run off the app host, with alerts in a Microsoft Teams channel through a Teams Workflows webhook. Until it is set up, nothing alerts anyone when the site or its certificate fails. [monitoring/README.md](monitoring/README.md) lists the checks (`/api/health`, the home page, a known article, the certificate and the admin sign-in page) and the setup.
- **Accessibility statement: draft.** The wording of `/accessibility` was last reviewed on December 23, 2026, but the University's accessibility office hasn't signed it off. Have the office review it before prod, then set `LAST_REVIEWED` in `app/accessibility/last-reviewed.ts` to the sign-off day and drop "(draft)" from the README's heading for it.
- **Least-privilege database role (optional hardening).** The app connects as `POSTGRES_USER`, which owns the schema and is a PostgreSQL superuser in the official image. The app needs only to read and change rows, so a role with only those rights limits what a flaw in the app could do. Compose and the app are not set up for this; to adopt it, create the role, test on dev, then point `DATABASE_URL` (and only `DATABASE_URL`) at it while migrations keep running as `POSTGRES_USER`. Run as `POSTGRES_USER`, with a new password:

  ```sql
  CREATE ROLE kb_app LOGIN PASSWORD 'replace-with-a-new-password';
  GRANT CONNECT ON DATABASE knowledge_base_prod TO kb_app;
  GRANT USAGE ON SCHEMA public TO kb_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kb_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kb_app;
  -- Tables and sequences that later migrations create as kb_prod get the same rights.
  ALTER DEFAULT PRIVILEGES FOR ROLE kb_prod IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kb_app;
  ALTER DEFAULT PRIVILEGES FOR ROLE kb_prod IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO kb_app;
  ```

  These rights cover everything the app does, including the `LOCK TABLE` statements in imports and topic changes. Run the migrations loop as `POSTGRES_USER`, never as `kb_app`.
