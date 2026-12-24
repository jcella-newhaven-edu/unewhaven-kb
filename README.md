# University of New Haven knowledge base

A Next.js knowledge base backed by PostgreSQL, with a Microsoft sign-in admin area for editors.

## Getting Started

Use Node.js 26 and PostgreSQL 19. Create a local PostgreSQL database, then apply the schema, the migrations, and the sample content before starting the development server.

```bash
npm ci
export DATABASE_URL='postgresql://<user>:<password>@localhost:5432/<database>'
(
  set -e
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
  for migration in db/migrations/*.sql; do
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  done
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/dev-seed.sql
) && npm run dev
```

You can run the same block again, for example after pulling new migrations. The schema and migrations can be applied more than once, and `db/dev-seed.sql` only adds its sample topic and article to an empty knowledge base, so it never brings back sample content you renamed or deleted.

Next.js also reads `DATABASE_URL` and the [sign-in variables](#environment-variables) from `.env.local`. Use your actual connection string and keep the file out of version control.

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

Before pushing, run the same checks as CI:

```bash
npm run lint
npm run typecheck
npm test
TEST_DATABASE_URL='postgresql://<user>:<password>@localhost:5432/postgres' npm run test:db
```

`npm run typecheck` generates the route types and runs `tsc6`, the TypeScript 6 compiler that `next build` also uses. The `typescript` dependency is the TypeScript 6 package because the ESLint TypeScript rules need its compiler API. Use the script rather than `npx tsc`.

`npm test` runs the tests in `tests/` with Vitest. The unit tests (`*.test.ts`) cover validation, slugs, the import and export format, image rules, search normalization, the sign-in cookie and sign-out, the admin actions' expired-session replies, the export and import route, which requests run the slug check in `proxy.ts`, and that `package.json` lists every imported package. The component tests (`*.test.tsx`) run in jsdom and cover the search dialog, the unsaved-changes warning, revision history, the theme toggle, table sorting, pasting images and links, the import preview, and saving the article editor. None of them need a database. To run one group, use `npx vitest run --project unit` or `npx vitest run --project components`. CI runs them with lint and typecheck on every push and pull request.

`npm run test:db` runs the PostgreSQL tests in `tests-db/`. They create a new database with a random name, apply `db/schema.sql`, every migration and `db/dev-seed.sql`, and drop the database when they finish. They cover migrations, revision merging, slug redirects, image cleanup and the public image lookup, article saves, search insights, content import and export, what article, topic and search results are cached, and the connection time limits. Set `TEST_DATABASE_URL` to a connection whose role can create databases, such as the `postgres` database on a local or dev PostgreSQL 19. The tests fail if `TEST_DATABASE_URL` is not set. CI runs them in the "Database tests" job on every push and pull request.

The test databases are named `kb_test_` followed by random letters and digits. A run that is stopped partway, for example with Ctrl-C, can leave some behind. To list them, connect with the same role and run `SELECT datname FROM pg_database WHERE datname LIKE 'kb\_test\_%';`. Drop each one with `DROP DATABASE "<name>" WITH (FORCE);` once no test run is using it.

## Database and builds

`npm run build` does not connect to PostgreSQL. Pages read the database when a request arrives and keep the results in an in-memory cache, which each admin change refreshes. The cache starts empty whenever the server restarts, so a restart never serves content from an earlier build. Search results, and article and topic URLs that match nothing published, are not cached, so requests for made-up searches or slugs cannot push real pages out of the cache.

The app needs `DATABASE_URL` only at runtime. Apply `db/schema.sql` and the migrations before starting a new version.

Requests for article and topic pages check the slug first. A previous URL of a published article returns a permanent `308` redirect to its current URL. Unknown or unpublished articles and unknown topics return `404`. The lookup uses its own two PostgreSQL connections, separate from the ones pages use, and PostgreSQL cancels it after 400 ms. If it fails or takes longer, the request continues and the page runs the same checks.

`GET /api/health` runs `SELECT 1` against PostgreSQL on every request. It returns `200` when the database answers and `503` when it does not. The Compose health check uses it.

While PostgreSQL is unavailable, `/api/search` and article images also return `503`, which is not cached.

The app limits each PostgreSQL statement to 30 seconds, each lock wait to 10 seconds, and an idle open transaction to 60 seconds. If an article save waits more than 10 seconds behind a content import, the editor shows an error and can try again. Imports and exports allow each statement up to 5 minutes.

The app sends `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` on every response, so other sites, including other subdomains, cannot show it in a frame.

To move content from another knowledge base, convert it to the JSON format in [Bulk import and export](#bulk-import-and-export) and import it from the admin area.

### Environment variables

| Variable | Used by | Value |
| --- | --- | --- |
| `DATABASE_URL` | App, at runtime | PostgreSQL connection string. Not needed to build. |
| `ADMIN_ORIGIN` | App, admin sign-in | The public origin, such as `https://kb.example.edu`. Use `https` except for `localhost` or `127.0.0.1`. |
| `ENTRA_TENANT_ID` | App, admin sign-in | The directory (tenant) ID |
| `ENTRA_CLIENT_ID` | App, admin sign-in | The application (client) ID |
| `ENTRA_CLIENT_SECRET` | App, admin sign-in | The client secret value from the app registration |
| `PORT`, `HOSTNAME` | Standalone server | Listening port and address. The image sets `3000` and `0.0.0.0`. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Compose database | Database name, user, and password for a new volume |
| `APP_PORT` | Compose | Host port for the app. Defaults to `3080`. |
| `APP_BIND` | Compose | Host address for `APP_PORT`. Defaults to `127.0.0.1`, so only the Docker host can reach it. |
| `POSTGRES_SEED_FILE` | Compose database build | Seed SQL for a new volume. Defaults to `./db/dev-seed.sql`. |
| `BUILD_COMMIT` | App build | Commit hash (7 to 40 hex characters) the site shows. See [Version and build number](#version-and-build-number). |
| `BUILD_TIME` | `npm run build` | Overrides the build time, as an ISO 8601 time such as `2026-12-23T15:42:00Z`. Defaults to when the build runs. Not passed to Docker builds. |

Admin sign-in stays off until `ADMIN_ORIGIN` and all three `ENTRA_*` variables are set. The public site works without them.

### Version and build number

The footer on every page shows the version and build number, such as `v0.1.0 · build 20261223.1542 (b849198)`. Signed-in editors also see a line at the end of each admin page with the build time and the full commit, linked to GitHub.

- The version is `version` in `package.json`.
- The build number is the time `next build` ran, in UTC, as `YYYYMMDD.HHMM`. Set `BUILD_TIME` to use a fixed time instead (`npm run build` only; Docker builds ignore it). The build fails if `BUILD_TIME` is not a valid ISO 8601 time.
- The commit in parentheses is the first 7 characters of `BUILD_COMMIT`, or else `GITHUB_SHA`, or else `git rev-parse HEAD` when the build runs in a Git checkout. If the first of these that is set is not 7 to 40 hex characters, the build prints a warning and shows no commit; it does not try the next one. Without a commit, the footer leaves out the part in parentheses.

All three are fixed when the app is built. Setting these variables on a running container changes nothing; rebuild instead. `npm run dev` shows `v0.1.0 · development` instead of a build number.

Docker builds don't include `.git`, so pass the commit in. Compose passes `BUILD_COMMIT` to the image build:

```bash
BUILD_COMMIT=$(git rev-parse HEAD) docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
```

When a tool such as Dockhand deploys the stack from its own environment variables, add a `BUILD_COMMIT=<commit>` line there or to the stack's environment file, and update it with each deploy. Without it, the footer shows the version and build time only.

To release a new version, run `npm version patch --no-git-tag-version` (or `minor`), which updates `version` in `package.json` and `package-lock.json`, and commit both files. Editing `version` in `package.json` by hand also works. The next build shows it.

## Docker

Each stack has its own private network for the app and PostgreSQL. The app also joins the external `proxy` network so a reverse proxy can reach it. PostgreSQL is not on `proxy`, so other stacks cannot connect to it. Every container on `proxy` can reach the app directly at `<project>-app:3000`, without going through the reverse proxy and its rate limits, and can set its own `X-Forwarded-For` header. Treat every container on `proxy` as trusted as the reverse proxy itself: attach only Nginx Proxy Manager and stacks you run and trust, and give other services their own network. If `proxy` does not already exist, create it once.

```bash
docker network create proxy
```

Give each stack a distinct Compose project name. On `proxy`, the app hostname is `<project>-app`, so a reverse proxy on that network can reach it at `<project>-app:3000`. On the stack's private network, the database hostname is `unewhaven-kb-db`. The older `<project>-db` hostname also still works there. Each project uses its own `<project>_postgres-19-data` volume, mounted at `/var/lib/postgresql`.

Create `.env.dev` for development and `.env.prod` for production. Replace the password placeholders with distinct passwords. Set the raw password in `POSTGRES_PASSWORD` and percent-encode any reserved URL characters in the password portion of `DATABASE_URL`. Add `ADMIN_ORIGIN` and the `ENTRA_*` variables to enable admin sign-in. Keep both files out of version control.

`.env.dev`

```dotenv
POSTGRES_DB=knowledge_base_dev
POSTGRES_USER=kb_dev
POSTGRES_PASSWORD='replace-with-dev-password'
DATABASE_URL='postgresql://kb_dev:replace-with-dev-password@unewhaven-kb-db:5432/knowledge_base_dev'
APP_PORT=3080
```

`.env.prod`

```dotenv
POSTGRES_DB=knowledge_base_prod
POSTGRES_USER=kb_prod
POSTGRES_PASSWORD='replace-with-prod-password'
DATABASE_URL='postgresql://kb_prod:replace-with-prod-password@unewhaven-kb-db:5432/knowledge_base_prod'
APP_PORT=3081
POSTGRES_SEED_FILE=./db/prod-seed.sql
ADMIN_ORIGIN=https://kb.example.edu
ENTRA_TENANT_ID=replace-with-tenant-id
ENTRA_CLIENT_ID=replace-with-client-id
ENTRA_CLIENT_SECRET='replace-with-client-secret'
```

Compose builds the PostgreSQL image from `db/Dockerfile`. When PostgreSQL initializes a fresh database volume, it runs `db/schema.sql`, then every file in `db/migrations` in name order, then the selected seed. It does not run them again on an existing volume.

For production, set `POSTGRES_SEED_FILE` to a SQL file that loads your initial topics and any articles you want to publish. The seed runs after the migrations, so it can use any table or column from `db/schema.sql` and `db/migrations`, such as topic icons and additional article topics. The article editor uses existing topics. Use a path relative to the repository root and include the file in the Docker build context. For Git-based deployments, include the file in the branch that the deployment checks out. The default seed is `./db/dev-seed.sql`. Instead of a seed, you can also start empty and use the admin JSON import.

If an initialization file fails, PostgreSQL leaves a partly initialized volume and skips initialization on later starts. For a new stack with no data yet, remove the volume with `docker compose --env-file .env.prod -p unewhaven-kb-prod down --volumes`, fix the file, and start again.

Start each stack with its matching environment file and project name. Run these commands from a shell without exported database or port settings, since Compose gives shell variables precedence over the environment file.

```bash
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait
```

`--build` builds the app image once, without a database, using the `runner` target of `Dockerfile`. The container then runs only `node server.js`, so restarts do not rebuild. Run the same command again to deploy new code. The app also listens on host port `APP_PORT`, which defaults to 3080, on `127.0.0.1` only. Set `APP_BIND` to publish it on another address.

`Dockerfile` and `db/Dockerfile` pin their base images by digest, so a rebuild uses the same Node and PostgreSQL images until you change them. Dependabot (`.github/dependabot.yml`) opens weekly pull requests for new digests of both images (the tags carry only the major version), for npm packages, and for GitHub Actions. The PostgreSQL digest also appears twice in `.github/workflows/deployment-smoke.yml`. Dependabot updates only `db/Dockerfile`, so copy the new digest into both workflow lines in the same pull request; the "Database tests" job fails until they match. To update a digest by hand, replace it with the one `docker buildx imagetools inspect node:26-trixie-slim` (or `postgres:19-bookworm`) prints as `Digest`. New major versions are left out and need a planned upgrade.

### Nginx Proxy Manager

Attach Nginx Proxy Manager to the same external `proxy` Docker network as the app. For a project named `unewhaven-kb-dev`, use these settings in its Proxy Host. [Nginx Proxy Manager networking](https://nginxproxymanager.com/advanced-config/)

| Proxy Host setting | Value |
| --- | --- |
| Forward Scheme | `http` |
| Forward Hostname / IP | `unewhaven-kb-dev-app` |
| Forward Port | `3000` |

Use `<project>-app` for other project names. Configure public HTTPS in the Proxy Host's SSL tab. If Nginx Proxy Manager runs on a separate Docker host, set `APP_BIND` to an address on the app host that only the proxy host can reach, such as a private interface, and allow only the proxy host to that port in the firewall. Then use that address and the stack's `APP_PORT` instead. Docker's published ports bypass some host firewalls such as `ufw`, so filter in the `DOCKER-USER` chain or a network firewall. [Docker packet filtering](https://docs.docker.com/engine/network/packet-filtering-firewalls/)

Earlier versions published `APP_PORT` on every host address. Before redeploying an existing stack, check that each proxy host forwards to `<project>-app` port `3000`. If one forwards to the app host's IP and `APP_PORT`, set `APP_BIND` first, or the proxy gets connection refused and returns 502. Anyone who opens `http://<host>:3080` directly also loses access.

The app starts in a few seconds once PostgreSQL is healthy. The `--wait` option waits for the Compose health checks to pass. The app's health check fails while it cannot reach PostgreSQL. If 502 persists, check the application logs and confirm the proxy can reach the upstream. Set `NPM_CONTAINER` to the name of your Nginx Proxy Manager container.

```bash
docker compose --env-file .env.dev -p unewhaven-kb-dev logs --tail 80 nextjs
docker exec "$NPM_CONTAINER" curl --fail --verbose --max-time 5 http://unewhaven-kb-dev-app:3000/api/health
```

If the app reports `Ready` and the hostname fails to resolve from the proxy, inspect the `proxy` network to confirm both containers are attached.

#### Rate limits

The app does not rate-limit requests itself. `deploy/nginx-proxy-manager` has per-client limits for Nginx Proxy Manager. A client is one IP address as Nginx Proxy Manager sees it.

| Requests | Limit per client | Protects |
| --- | --- | --- |
| `/api/admin/auth/login` | 10 a minute, burst of 5 | Starting Microsoft sign-in |
| `/api/search` | 10 a second, burst of 50 | Search-as-you-type queries against PostgreSQL |
| Every request other than `GET` and `HEAD` | 5 a second, burst of 20 | Server actions, such as the search form and admin saves, plus sign-out, image uploads, and imports |

Server actions post to whichever page is open, so the last limit matches the request method on every path rather than one location. A search form submitted before JavaScript loads has no `Next-Action` header, so the header alone would miss it. Other `GET` requests, such as reading articles, are not limited.

`http_top.conf` defines the limits and is shared by every proxy host. `advanced.conf` turns them on for one proxy host. Set them up in this order. If the Advanced settings refer to zones that do not exist yet, the configuration check fails and Nginx Proxy Manager takes the proxy host offline.

1. Add the contents of `http_top.conf` to `/data/nginx/custom/http_top.conf` in the Nginx Proxy Manager container. On the host, that is `nginx/custom/http_top.conf` under the folder or volume mounted at `/data`, often `./data` next to Nginx Proxy Manager's compose file. Other proxy hosts may already have lines in that file, so add to it rather than replace it. From a checkout on the same Docker host, first check whether the file exists and whether it already defines these zones:

   ```bash
   docker exec "$NPM_CONTAINER" cat /data/nginx/custom/http_top.conf
   ```

   If it says `No such file or directory`, copy the file in:

   ```bash
   docker exec "$NPM_CONTAINER" mkdir -p /data/nginx/custom
   docker cp deploy/nginx-proxy-manager/http_top.conf "$NPM_CONTAINER":/data/nginx/custom/http_top.conf
   ```

   If it exists and has no `kb_` zones yet, append to it instead. Run this once; a second run adds the zones twice and the check in step 2 fails.

   ```bash
   docker exec -i "$NPM_CONTAINER" sh -c 'cat >> /data/nginx/custom/http_top.conf' < deploy/nginx-proxy-manager/http_top.conf
   ```

   If it already has the `kb_` zones from an earlier setup, edit those lines to match `http_top.conf` instead of adding them again.

2. Check the configuration and reload Nginx Proxy Manager. Restarting its container also works.

   ```bash
   docker exec "$NPM_CONTAINER" nginx -t
   docker exec "$NPM_CONTAINER" nginx -s reload
   ```

3. As an Nginx Proxy Manager administrator, open the proxy host's **Edit → Advanced** tab, paste `advanced.conf` into **Custom Nginx Configuration**, and save. Saving reloads the proxy. Do this for each stack's proxy host. The dev and prod hosts share the zones, so a client's requests to both count together.

To test, send more requests than the burst allows. The command below sends 120 searches, 20 at a time, so they arrive faster than the limit. Sent one after another over HTTPS, they would be too slow to reach it. Roughly 50 to 70 return `200` and the rest `429`. Nginx Proxy Manager logs each rejected request as `limiting requests` in `/data/logs/proxy-host-<id>_error.log`. The test briefly blocks searches from everyone who shares your address, so run it from somewhere other than a busy campus network.

```bash
seq 120 | xargs -P 20 -I{} curl -s -o /dev/null -w '%{http_code}\n' "https://kb.example.edu/api/search?q=test" | sort | uniq -c
```

Many readers on campus can share a few NAT addresses, and each address counts as one client. The search limit is set well above what one person types for that reason. If readers on campus get `429` responses or the error log shows rejections from a campus address, raise `rate` in `http_top.conf` and `burst` in `advanced.conf`, then repeat steps 1 to 3. There is no limit on page views, since one would block shared addresses first.

The limits use the address that connects to Nginx Proxy Manager. Check the `[Client …]` addresses in `/data/logs/proxy-host-<id>_access.log`. If they show a load balancer, a CDN, or a Docker gateway such as `172.17.0.1` instead of visitors, every visitor shares one limit. If a load balancer or CDN sits in front of Nginx Proxy Manager, configure `set_real_ip_from` and `real_ip_header` for it. [nginx real IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html)

By default, Nginx Proxy Manager accepts an `X-Real-IP` header from any private address as the client address. A client on a private campus network could then choose its own address for each request. The `set_real_ip_from 127.0.0.1;` line in `advanced.conf` replaces that list for this proxy host, so Nginx Proxy Manager uses the connecting address. Replace it with your load balancer's or CDN's addresses if you have one. The app's search insights read the same address, so this also keeps one client from appearing as many.

### Standalone image

To build and run the production image without Compose, export `DATABASE_URL` for an initialized database. The build does not need it. The address must be reachable from inside the container, so use a hostname or IP other than `localhost`. Export `ADMIN_ORIGIN` and the `ENTRA_*` variables to enable admin sign-in.

```bash
docker build --build-arg BUILD_COMMIT="$(git rev-parse HEAD)" -t unewhaven-kb .
docker run --rm --init -p 127.0.0.1:3080:3000 \
  --env DATABASE_URL \
  --env ADMIN_ORIGIN --env ENTRA_TENANT_ID --env ENTRA_CLIENT_ID --env ENTRA_CLIENT_SECRET \
  unewhaven-kb
```

## Knowledge base administration

Open `/admin` to sign in with Microsoft. The knowledge base creates or updates the account in PostgreSQL at successful sign-in. It identifies each account by its Entra tenant ID and object ID, and reads permissions from the Entra ID token.

| Entra app role value | Permissions |
| --- | --- |
| `KB.Editor` | Create and edit articles and topics, change article URLs, save drafts, publish and unpublish |
| `KB.Admin` | All editor permissions plus delete articles and topics, view users and article attribution |

Article URLs are set in the editor. When the URL of a published article changes, its previous URL redirects permanently to the new one. Still update links that used the previous URL. Use **Topics** in the admin navigation to manage topics and subtopics. Before deleting a topic, reassign its articles and move or delete its subtopics.

On each topic or subtopic, choose an icon for its public listing. Existing topics use the open-book icon until an editor or administrator chooses another.

An article has one primary topic for its breadcrumb and can also appear under additional topics or subtopics. The editor supports labeled content tabs, HTTPS image links, and PNG, JPEG, GIF, and WebP uploads up to 5 MiB. Uploads are stored in PostgreSQL and become public when used in a published article. An upload that no article, working draft, or revision uses is removed after 24 hours, so save the article after uploading an image. If an upload was removed while the editor was open, the save says so; remove the image and upload it again.

Every image needs alt text that describes it. An uploaded image pasted or entered by its full address on this site (`ADMIN_ORIGIN`) is stored as `/api/article-images/<id>`. Other addresses on this site can't be used as images. Links must start with `https://`, `http://`, `mailto:`, `/`, or `#`; the editor drops pasted links of other kinds, and a save that still has one names the link to change. Web and email addresses typed or pasted as text still become links, such as `www.newhaven.edu` to `http://www.newhaven.edu` and `help@newhaven.edu` to `mailto:help@newhaven.edu`.

Changing an article's content doesn't send its review owner or due date, so someone marking the article reviewed in the meantime doesn't block the save. If both of you change the review settings, the editor keeps your edits and offers **Undo review changes**, so the rest can still be saved. Changing only the review owner or due date of a published article saves them directly, without a working draft.

Admin sessions last an hour. If a save, image upload, import, export, or another admin action fails because the session ended, the message includes a **Sign in again** link that opens sign-in in a new tab. Sign in there, then come back and try again: the editor keeps unsaved edits. Signing out always clears the session cookie, even if the database can't be reached.

Revision history lists the 50 most recent revisions of an article. Draft saves by the same editor within 10 minutes of each other are merged into one revision, for up to an hour after that revision's first save. Intermediate states inside a merged revision are not kept. The admin article pages show first publication and last edit dates when available. Only administrators can see the author and last editor.

Administrators can open **Admin → Users** to see accounts that have signed in to the knowledge base. A user’s page shows their last sign-in and the articles they authored or are listed as the latest editor of, including drafts.

### Bulk import and export

Editors and admins can open **Admin → Import / Export**. Export the entire knowledge base, topics only, or the articles in a selected topic and its subtopics. Import the exported JSON on another stack, or use an export as a template.

Exports include topics, articles (published and unpublished), their rich text and topic assignments, the uploaded images they use, and the old-URL redirects of exported articles. They do not include working drafts of published articles, revision history, review owners, review due dates or last-reviewed dates, because accounts differ between stacks. Publish or discard working drafts before exporting if you want those edits to move. An export fails if an article uses an uploaded image that no longer exists, and the error names the articles to fix.

Choose a file and preview it before applying. The default skips matching slugs. **Update existing content** replaces matching topics and articles, including their publication status and topic assignments. Records absent from the file stay in place. New article authors are recorded as the importing user. Imports keep the authors of existing articles.

Import matches articles by slug. If the file says an article was renamed (it has a redirect from a slug that is still an article on this stack), the preview reports it instead of creating a duplicate: rename that article to its new slug here, or delete it, then import again. In **Update existing content** mode an existing redirect is moved to the article the file names; in the default mode it is left as it is. Import applies the same checks as saving, so files with images that have no alt text, or that point at other addresses on the importing site, are rejected until they are fixed.

A JSON file may contain just topics or just articles. Use an empty array for the other group. The `images` and `redirects` arrays are optional; each redirect is `{ "oldSlug": "...", "articleSlug": "..." }` and must lead to an article in the same file. Article topic slugs must exist on the destination or be included in the file. For older content, replace `#`, `?`, or `%` in slugs and their references before importing.

```json
{
  "format": "unewhaven-kb",
  "version": 1,
  "topics": [
    {
      "slug": "accounts-and-sign-in",
      "title": "Accounts & Sign-In",
      "icon": "lock-closed"
    }
  ],
  "articles": [
    {
      "slug": "reset-your-password",
      "title": "Reset your password",
      "topicSlug": "accounts-and-sign-in",
      "bodyText": "Open the university account portal to reset your password.",
      "published": false
    }
  ]
}
```

Files can be up to 32 MiB and can contain up to 10,000 topics, articles, images, or redirects per array. If a reverse proxy enforces a lower request limit, raise it to 32 MiB for `/api/admin/content-transfer`. Nginx Proxy Manager waits 60 seconds for a response by default, so a very large import or export can time out at the proxy. Raise `proxy_read_timeout` for that path if it does.

### Microsoft sign-in and database setup

In Microsoft Entra, create a single-tenant app registration. Add a **Web** redirect URI ending in `/api/admin/auth/callback` and create the two app roles above with **Users/Groups** as the allowed member type. Assign users or groups to those roles in the associated enterprise application. For separate dev and prod stacks, register their exact redirect URIs and use the matching origin in each stack. [Microsoft Entra app role setup](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps)

Set `ADMIN_ORIGIN`, `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, and `ENTRA_CLIENT_SECRET` (see [Environment variables](#environment-variables)) in the stack's environment file, or in `.env.local` for local development with `ADMIN_ORIGIN=http://localhost:3000`. Compose passes them to the app at runtime.

For example, the redirect URI for `https://kb.example.edu` is `https://kb.example.edu/api/admin/auth/callback`. Forward the public host and protocol through your reverse proxy so browser requests and server actions use the same origin.

If the reverse proxy enforces an upload limit, allow at least 6 MiB for requests to `/api/admin/article-images` to accommodate image uploads and multipart headers.

The app does not rate-limit requests. Set per-client limits in the reverse proxy for `/api/admin/auth/login`, `/api/search`, and server actions as described in [Rate limits](#rate-limits). Server actions such as the search form post to whichever page is open, so a limit on one path does not cover them.

Admin sign-in keeps its in-progress state in an encrypted cookie, so sign-in requests store nothing on the server. Changing `ENTRA_CLIENT_SECRET` cancels sign-ins that are in progress; users only need to sign in again.

Search insights count each client once per term per day, and each client can add at most 10 terms a day. The client is the last `X-Forwarded-For` address, which the reverse proxy appends. Keep the app reachable only through the reverse proxy, since a client that reaches it directly can set that header itself. That includes every container on the shared `proxy` Docker network (see [Docker](#docker)). Compose publishes `APP_PORT` on `127.0.0.1` for this reason; if you change `APP_BIND`, firewall the port as described in [Nginx Proxy Manager](#nginx-proxy-manager). With Nginx Proxy Manager, also add the `set_real_ip_from` line from [Rate limits](#rate-limits), or a client on a private network can choose the address the proxy appends. Search terms can include personal names, and are kept for 30 days.

Apply the migrations to an existing database before starting a new version of the app. They can be run again safely, in name order. The app fails to save revisions until `008-revision-merging-and-image-cleanup.sql` has been applied, and records no search insights until `009-search-insight-clients.sql` has been applied. `010-drop-oidc-transactions.sql` drops a table that sign-in no longer uses. App versions from before sign-in moved to an encrypted cookie still write to that table and cannot sign anyone in once it is gone, so apply 010 as part of the usual migrate-then-redeploy steps. `011-drop-published-image-paths-index.sql` drops an index the image route no longer uses; it can be applied at any time. The article workflow migration adds a baseline revision for each existing article using its saved content, topic assignments, and publication status.

```bash
(
  set -e
  for migration in db/migrations/*.sql; do
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  done
)
```

For an existing Compose deployment, rebuild the database image, run the migrations from the repository on its existing volume, and then rebuild and restart the app. Use the environment file and project name of the running stack.

```bash
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait unewhaven-kb-db
(
  set -e
  for migration in db/migrations/*.sql; do
    docker compose --env-file .env.dev -p unewhaven-kb-dev exec -T unewhaven-kb-db \
      sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$migration"
  done
)
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
```

GitHub Actions runs lint and the type check, builds the app without a database, and checks its public routes, the footer's version and commit, redirects, and health check against both a fresh PostgreSQL database and an upgraded database with existing content. It also builds both Docker images and starts the Compose stack. These checks run on pushes and pull requests to `dev` and `main`.
