# University of New Haven knowledge base

A Next.js knowledge base backed by PostgreSQL, with a Microsoft sign-in admin area for editors.

## Getting Started

Use Node.js 26 and PostgreSQL 19. Create a local PostgreSQL database, then apply the schema, any migrations, and the sample content before starting the development server.

```bash
npm ci
export DATABASE_URL='postgresql://<user>:<password>@localhost:5432/<database>'
(
  set -e
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
  for migration in $(find db/migrations -maxdepth 1 -name '*.sql' | LC_ALL=C sort); do
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  done
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/dev-seed.sql
) && npm run dev
```

`db/schema.sql` is the full schema, and `db/migrations` holds any schema changes made after it. The loop lists them with `find` rather than a glob, so it also works in zsh when there are none. You can run the same block again, for example after pulling new migrations. The schema and migrations can be applied more than once, and `db/dev-seed.sql` only adds its sample topic and article to an empty knowledge base, so it never brings back sample content you renamed or deleted.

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

`npm test` runs the tests in `tests/` with Vitest. The unit tests (`*.test.ts`) cover validation, slugs, the import and export format, image rules, search normalization, the audience words a search can name (`lib/search-audience.ts`), search keywords and synonym groups (how terms are normalized and matched, and that the groups carried over from the app expand for the words they used to), the sign-in cookie and sign-out, the admin actions' expired-session replies, role parsing from Entra and what student workers may not do, the export and import route, which requests run the slug check in `proxy.ts`, the security headers, which user agents get page metadata in `<head>`, image processing (metadata removal, orientation, resizing, lossless PNG, animation, refusing damaged or oversized files and long animations, keeping an upload as sent only when its structure holds nothing but the image, and only uploads failing when sharp can't load) and the image file store (including flushing files to disk), the server log format and what it redacts, the request error log, the health check's time limit, and that `package.json` lists every imported package. The component tests (`*.test.tsx`) run in jsdom and cover the search dialog, the **Contact the Help Desk** panel and its copy button, axe accessibility checks and focus after a search, how article bodies and their outlines are prepared, the unsaved-changes warning in the article, topic and alert forms, revision history, the theme toggle, table sorting, pasting images and links, pasting and dropping image files, editing tables, the import preview, saving the article editor and its search keywords, the related guides picker (adding, the limit of 5, moving, removing, focus and phone touch targets) and the public **Related guides** list, the **Articles** table's row actions (the **More actions** menu's items for each role, its names, keyboard use and dialogs) and column view (the cookie, presets, hiding columns, a hidden sorted column, and resizing by keyboard, pointer and buttons), the search synonym form, and the editor and dashboard chips for each role, including submitting for review and returning with a note. None of them need a database. To run one group, use `npx vitest run --project unit` or `npx vitest run --project components`. CI runs them with lint and typecheck on pushes and pull requests to `dev` and `main`.

`npm run test:db` runs the PostgreSQL tests in `tests-db/`. They create a new database with a random name, apply `db/schema.sql`, any migrations and `db/dev-seed.sql`, and drop the database when they finish. They cover the schema and migrations, revision merging, slug redirects, student workers' review requests and what they may not do, image uploads, serving, the move of images out of the database, image cleanup and the file sweep, the public image lookup, article saves, search insights, article feedback counts and limits, article view counts (what is stored, the Connecticut day, published articles only, the per-address cap, renames, deletions and the 400-day retention), service alerts, the audit log, the article trash, content import and export, search keywords and synonym groups (finding an article by a keyword alone, keywords through drafts, publishing, revisions, Duplicate and import, synonym groups from the database, their cache and who may change them), searches that name an audience (the two tiers, a bare "student", the guides left out, a chosen filter winning, limits, synonyms and what Search insights record), related guides (the limits, drafts, publishing, revisions, Duplicate, renamed and deleted guides, saving a form opened before a guide was renamed, which ones the page lists and the fallback order, the cache refresh when a guide is unpublished, renamed or trashed, and export and import), what article, topic, search and synonym results are cached, and the connection time limits. Set `TEST_DATABASE_URL` to a connection whose role can create databases, such as the `postgres` database on a local or dev PostgreSQL 19. The tests fail if `TEST_DATABASE_URL` is not set. CI runs them in the "Database tests" job on pushes and pull requests to `dev` and `main`.

The test databases are named `kb_test_` followed by random letters and digits. A run that is stopped partway, for example with Ctrl-C, can leave some behind. To list them, connect with the same role and run `SELECT datname FROM pg_database WHERE datname LIKE 'kb\_test\_%';`. Drop each one with `DROP DATABASE "<name>" WITH (FORCE);` once no test run is using it.

## Database and builds

`npm run build` does not connect to PostgreSQL. Pages read the database when a request arrives and keep the results in an in-memory cache, which each admin change refreshes. The cache starts empty whenever the server restarts, so a restart never serves content from an earlier build. Search results, and article, topic and getting started URLs that match nothing published, are not cached, so requests for made-up searches or slugs cannot push real pages out of the cache. The search synonym groups search reads are cached for up to a few hours, and saving one on **Search synonyms** refreshes them at once.

The app needs `DATABASE_URL` only at runtime. Before starting a new version, apply any new migrations (see [Microsoft sign-in and database setup](#microsoft-sign-in-and-database-setup)).

Requests for article, topic and getting started pages check the slug first. A previous URL of a published article returns a permanent `308` redirect to its current URL. Unknown or unpublished articles, unknown topics, and getting started groups that aren't a published page on this site return `404`. The lookup uses its own two PostgreSQL connections, separate from the ones pages use, and PostgreSQL cancels it after 400 ms. If it fails or takes longer, the request continues and the page runs the same checks. Old links to a topic on the 0.4.0 All guides page, `/articles?topic=<slug>`, return a permanent `308` redirect to `/topics/<slug>`, with the `topic` parameter dropped and any other query kept; `/articles` without `topic` doesn't run this check.

`/robots.txt` (`app/robots.ts`) lets crawlers in except to `/api/`, apart from guide images under `/api/article-images/`, and points them at `https://kb.newhaven.edu/sitemap.xml`. It is the same on every stack and is built without a database. Dev is internal-only, so no crawler reaches it, and a rule that changed with the host or an environment variable could hide production from search engines if it were set wrong. `/admin` is left crawlable on purpose: admin pages send `noindex, nofollow`, and a crawler has to fetch a page to see that. If `/robots.txt` blocked `/admin`, a search engine could still list `https://kb.newhaven.edu/admin`, which every page's footer links to, as a bare link with no snippet. Signing in is still required, so a crawler only reaches the sign-in page. `/sitemap.xml` (`app/sitemap.ts`) lists the home page, **Topics**, each topic and subtopic with published guides, **All guides**, every published guide with its **Updated** time as `lastmod`, **Getting started** and each published group page on it that lists a published guide (not links to other sites), and the accessibility statement. It renders at request time from the same cached queries as the pages, so the build stays free of the database and the sitemap follows publishing without a rebuild. Neither file goes through the slug check above.

`GET /api/health` runs `SELECT 1` against PostgreSQL on every request. It returns `200` with `{"status":"ok"}` when the database answers within 2 seconds, and `503` with `{"status":"unavailable"}` when it fails or takes longer, so a database that accepts connections but never answers cannot hang the check. The body never includes the version, build or error details; the app logs the failure instead. The Compose health check uses it, and so should an uptime monitor: see [deploy/monitoring/README.md](deploy/monitoring/README.md) for what to monitor and an example setup.

While PostgreSQL is unavailable, `/api/search` and article images also return `503`, which is not cached. `/api/site-alerts` keeps answering from the last alerts the app process read, and returns `503` only if that process hasn't read them since it started.

The app limits each PostgreSQL statement to 30 seconds, each lock wait to 10 seconds, and an idle open transaction to 60 seconds. If an article save waits more than 10 seconds behind a content import, the editor shows an error and can try again. Imports and exports allow each statement up to 5 minutes.

The app sends `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'` and `X-Frame-Options: DENY` on every response, so other sites, including other subdomains, cannot show it in a frame, and pages cannot load plugins, change their base address with a `<base>` tag, or submit forms to another site. The policy has no `script-src` yet, because the pages' static shell is built without a nonce. Every response also sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, so other sites see only the origin and never an article path or search, and a `Permissions-Policy` that turns off the camera, microphone, location and other browser features the app does not use. The sign-in routes keep `Referrer-Policy: no-referrer`, and article images keep their sandbox policy. `next.config.ts` sets these headers, and they take precedence over the same headers set by a route. Set `Strict-Transport-Security` (HSTS) in the reverse proxy instead; see [Nginx Proxy Manager](#nginx-proxy-manager).

To move content from another knowledge base, convert it to the JSON format in [Bulk import and export](#bulk-import-and-export) and import it from the admin area.

### Link previews and structured data

A link to a public page pasted into Teams, Slack, LinkedIn, Facebook, X or Mastodon shows a preview card from the page's Open Graph and Twitter card tags. Every public page names the site as "University of New Haven Knowledge Base" (`SITE_NAME`, as the header shows it), with locale `en_US`, a `summary_large_image` Twitter card, and the share image. The image (`app/opengraph-image.tsx`, served at `/opengraph-image`) is a 1200 × 630 PNG with the header's book icon, the site's name, `SITE_DESCRIPTION` and `kb.newhaven.edu` on the home page hero's navy, built once by `next build` with no database. Its text is Geist Regular, which `next/og` bundles: the image renderer can't read the WOFF2 file in `app/fonts`. It has no logo, so there's nothing to keep in step with the University's branding.

- **Articles:** type `article`, the article's title and summary, its URL, `article:modified_time` (its **Updated** time) and `article:published_time` (when it was first published, if that's recorded and not after the last update).
- **Home page, topics and subtopics, Getting started and each group page:** the page's title and description (a topic without a description, and the home page, use `SITE_DESCRIPTION`) and its URL.
- **Other public pages** (Topics, All guides, Search, the accessibility statement): the site's fields with the page's own title and description, and no URL.
- **Admin pages:** no preview tags at all, and `noindex, nofollow` as before.

Articles, topics, the home page and the Getting started pages also name their canonical address (`<link rel="canonical">`), always the current URL slug on `https://kb.newhaven.edu`, which is also the preview's URL. Preview URLs and the image address use `SITE_ORIGIN` on every stack, like the sitemap, so a link shared from dev previews with production's address and image. `lib/link-previews.ts` holds the shared fields and `pagePreview()`, which pages with their own preview use: Next.js replaces a parent's Open Graph fields whole instead of merging them, so `pagePreview()` adds the site's fields and carries the share image over.

**Which agents get the tags in `<head>`:** article, topic and Getting started group pages work out their title, preview tags and canonical link at request time, so Next.js normally streams them into the page's `<body>` after the prerendered shell, where they stay. Google ignores a canonical link outside `<head>`, and simple previewers that don't run scripts read only `<head>`. So `htmlLimitedBots` in `next.config.ts` makes Next.js wait for the metadata and put it in `<head>` for Next.js's own list of crawlers and previewers (among them Bingbot, Teams' `SkypeUriPreview`, `Slackbot`, `LinkedInBot`, `facebookexternalhit`, `Twitterbot`, `Discordbot` and `WhatsApp`), plus `Googlebot` and `Mastodon`. Those requests skip the prerendered shell, and the metadata comes from the cached article or topic, so they cost little. Browsers and every other agent keep the streamed tags, which is why they aren't matched: a pattern that matched everyone would make every page, the home page included, render per request. The home page, **Getting started** and the other pages without request-time metadata have their tags in `<head>` for everyone. If a preview service shows no card for an article, check whether its user agent (in the proxy's access log) is matched, and add it to the pattern only if that service needs the tags in `<head>`. Outlook hasn't been checked yet; the runbook's launch checks cover it.

Each article page also has structured data for search engines: one `<script type="application/ld+json">` (`components/JsonLd.tsx`, built by `lib/structured-data.ts`) with a schema.org `BreadcrumbList` matching the page's breadcrumb (Home, the topic, the subtopic if any, then the article) and a `TechArticle` with the title, summary, URL, `dateModified`, `datePublished` when known, the University as publisher and, for a guide written for students or for faculty and staff, an `audience` (a schema.org `Audience` whose `audienceType` is "Students" or "Faculty and staff"). The JSON escapes `<`, `>` and `&`, so a title such as `</script>` can't end the element. The browser never runs it, so the Content-Security-Policy's script rules don't apply to it: it works with today's policy, which has no `script-src`, and would keep working, without a nonce, if a nonce-based `script-src` were added. Check a page with Google's [Rich Results Test](https://search.google.com/test/rich-results) or the [Schema Markup Validator](https://validator.schema.org/).

Preview services cache what they fetch, often for days, so a changed title or image can take a while to show in a card that was already shared.

### Server logs

The app writes its own log entries as JSON lines, one object per line, through `lib/log.ts`. Each line has `time`, `level` (`info`, `warn` or `error`), `message`, the app's `version` and `build` number, and fields for the event. In Docker they appear in `docker compose logs nextjs` next to Next.js's own output.

- **Request errors**: `instrumentation.ts` logs every error that Next.js catches in a page, route handler, server action or `proxy.ts` as `Request failed.`, with the error `digest`, the method, the path without its query string, the route (`routePath`, `routeType`) and the error's name and message. The error page a reader sees shows the same digest as **Reference**, so find the matching line with `docker compose --env-file .env.prod -p unewhaven-kb-prod logs nextjs | grep '"digest":"<digest>"'`. Next.js can log one error more than once.
- **Admin sign-in**: a failed sign-in logs `Could not start admin sign-in.` or `Could not finish admin sign-in.` with the error class and Microsoft's error code and description, such as `AADSTS7000222` when the client secret has expired, plus Entra's trace and correlation IDs; or a `reason` when the sign-in took longer than 10 minutes or the ID token didn't match. Someone without a role logs `Admin sign-in denied`. The person still sees the same message as before.
- **Sign-in settings**: when some but not all of `ADMIN_ORIGIN` and the `ENTRA_*` variables are set, or one is invalid, admin sign-in stays off and the app logs an error such as `Admin sign-in is off: ENTRA_CLIENT_SECRET is not set.` or `Admin sign-in is off: ADMIN_ORIGIN must use https, or http on a loopback address.`, at most once a minute. It names the variable and what is wrong with it, never its value. Nothing is logged when none of them is set.
- **Repeated failures**: an error that can happen on every public request, such as the database being down during a search, an image lookup, a home page section, the not-found page's suggestions or the slug check in `proxy.ts`, is logged at most once a minute per message per app process. The next line for that message has a `skipped` count of the lines left out.

The logger never writes request bodies, headers, cookies, tokens, authorization codes, search queries or email addresses. It replaces fields with names like `token`, `secret`, `cookie`, `session`, `email`, `code`, `state`, `q`, `query`, `search` or `body` with `[redacted]`, drops the query string from `path` and `url` fields, masks email addresses, JSON Web Tokens, bearer tokens and parameters such as `code=` or `q=` inside any text, and logs errors as their name, message and code, plus the table, column, constraint or routine a PostgreSQL error names (never its `detail`, which holds row values), without the stack. An error message from PostgreSQL can still quote a value it rejected, so keep logs as private as the database. Docker keeps up to 50 MB of logs per container (see [Docker](#docker)).

### Environment variables

| Variable | Used by | Value |
| --- | --- | --- |
| `DATABASE_URL` | App, at runtime | PostgreSQL connection string. Not needed to build. |
| `ADMIN_ORIGIN` | App, admin sign-in | The public origin, such as `https://kb.newhaven.edu`. Use `https` except for `localhost` or `127.0.0.1`. |
| `ENTRA_TENANT_ID` | App, admin sign-in | The directory (tenant) ID |
| `ENTRA_CLIENT_ID` | App, admin sign-in | The application (client) ID |
| `ENTRA_CLIENT_SECRET` | App, admin sign-in | The client secret value from the app registration |
| `PORT`, `HOSTNAME` | Standalone server | Listening port and address. The image sets `3000` and `0.0.0.0`. |
| `ARTICLE_IMAGE_DIR` | App, at runtime | Directory for uploaded images' files. Defaults to `/app/data/article-images` in production, which is the `article-images` volume in Compose, and to `data/article-images` in the checkout otherwise. See [Uploaded images](#uploaded-images). |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Compose database | Database name, user, and password for a new volume |
| `APP_PORT` | Compose | Host port for the app. Defaults to `3080`. |
| `APP_BIND` | Compose | Host address for `APP_PORT`. Defaults to `127.0.0.1`, so only the Docker host can reach it. |
| `POSTGRES_SEED_FILE` | Compose database build | Seed SQL for a new volume. Defaults to `./db/dev-seed.sql`, which adds a sample topic and article. Use `./db/prod-seed.sql`, which adds nothing, for production. |
| `APP_MEMORY_LIMIT`, `APP_CPUS` | Compose | Memory and CPU limits for the app container, such as `1g` and `1.0`. Default to `1g` and `1.0`. |
| `DB_MEMORY_LIMIT`, `DB_CPUS` | Compose | Memory and CPU limits for the PostgreSQL container. Default to `1g` and `1.0`. |
| `BUILD_NUMBER` | App build | Overrides the build number, a positive whole number. Defaults to the commit count from `.git`. See [Version and build number](#version-and-build-number). |
| `BUILD_COMMIT` | App build | Overrides the commit (7 to 40 hex characters) shown on admin pages. Defaults to `GITHUB_SHA` or the commit from `.git`. |
| `BUILD_TIME` | `npm run build` | Overrides the build time, as an ISO 8601 time such as `2026-12-23T15:42:00Z`. Defaults to when the build runs. Not passed to Docker builds. |

Admin sign-in stays off until `ADMIN_ORIGIN` and all three `ENTRA_*` variables are set and valid. The public site works without them. If only some are set, or one is invalid, the server log names it (see [Server logs](#server-logs)).

### Version and build number

Signed-in editors and administrators see one version line at the end of every admin page, such as `v0.1.0 (build 64)`. Hover over or focus it for the build number, build time and commit. Select it to open **What's new**, which lists this version's changes from `CHANGELOG.md`, any changes not released yet, and the build details with the full commit linked to GitHub. Its **Release** row links to `CHANGELOG.md` on GitHub as the build's commit has it (or on the `dev` branch when the commit isn't known), which exists on `dev` builds too; a release tag exists only once the version reaches `main`. Its **Earlier versions** link opens **Version history** (`/admin/versions`), which lists every version in the changelog and links to the [GitHub releases](https://github.com/jcella-newhaven-edu/unewhaven-kb/releases). Public pages show no version.

- **Version**: the newest released version in `CHANGELOG.md`, the first `## [x.y.z] - YYYY-MM-DD` heading below `## [Unreleased]`. `version` in `package.json` must match it. `npm test` and the release workflow fail when they differ; a build only prints a warning and uses the changelog's version, so a forgotten `package.json` change does not block a deployment.
- **Build number**: the number of commits in the build's history (`git rev-list --count HEAD`). `BUILD_NUMBER` overrides it; if it is set but is not a positive whole number, the build prints a warning and counts commits instead. A shallow clone has only part of the history, so it gets no count, and neither does a build without `.git` or without git. The count belongs to the branch: `dev` and `main` can give the same code different numbers, and a rebase can lower it, so the commit in the version details is what identifies a build exactly.
- **Commit**: `BUILD_COMMIT`, or else `GITHUB_SHA`, or else `git rev-parse HEAD` when the build runs in a Git checkout. If the first of these that is set is not 7 to 40 hex characters, the build prints a warning and shows no commit; it does not try the next one.
- **Build time**: when `next build` ran. `BUILD_TIME` sets a fixed time instead (`npm run build` only; Docker builds ignore it). The build fails if `BUILD_TIME` is not a valid ISO 8601 time.

Without a build number the line shows the short commit instead, such as `v0.1.0 (098fbd5)`, and with neither just `v0.1.0`. `npm run dev` shows `v0.1.0 (development)`.

All of these, and the changelog, are fixed when the app is built: `next.config.ts` reads them once and Next.js inlines them into the server code. Setting the variables on a running container changes nothing; rebuild instead. The build fails if `CHANGELOG.md` is malformed, for example a heading other than `## [x.y.z] - YYYY-MM-DD` or `### Added`/`Changed`/`Deprecated`/`Removed`/`Fixed`/`Security`, a date that isn't `YYYY-MM-DD`, versions out of order or repeated, or no released version. Entries are `- ` bullets, which may be nested by two spaces and use `` `code` ``, `**bold**`, `*italic*` and `[links](https://...)` to `http(s)` or relative addresses; other links show as plain text. On the admin pages a link starting with `/` opens that app page, and other relative links, such as `docs/setup.md` or `#unreleased`, resolve against `CHANGELOG.md` on the `dev` branch on GitHub, as they do there.

Docker builds read `.git` from the build context: the builder stage installs git, and the image that runs the app gets neither git nor `.git`. A deployment from a full clone, such as `git clone` without `--depth`, therefore needs no extra settings. If the deployment tool, such as Dockhand, builds from a shallow clone or a context without `.git`, the line falls back to the commit or just the version. In that case compute `BUILD_NUMBER` and `BUILD_COMMIT` from the checkout for each deployment, as below; Compose passes both to the image build. Don't save fixed values in the stack's environment file: `BUILD_NUMBER` takes precedence over git, so every later build would show the same number.

```bash
BUILD_NUMBER=$(git rev-list --count HEAD) BUILD_COMMIT=$(git rev-parse HEAD) \
  docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
```

#### Releasing a version

Add each change to the `## [Unreleased]` section of `CHANGELOG.md` in the same pull request, under `### Added`, `### Changed`, `### Fixed`, `### Removed` or `### Security`. Builds from `dev` show these under **Not released yet**. To release:

1. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [x.y.z] - YYYY-MM-DD` with today's date and add a new, empty `## [Unreleased]` above it. Use a minor version for new features and a patch version for fixes only.
2. Update the links at the end: point `[Unreleased]` at `compare/vx.y.z...HEAD` and add `[x.y.z]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/vx.y.z`.
3. Run `npm version x.y.z --no-git-tag-version`, which updates `version` in `package.json` and `package-lock.json`.
4. Commit the three files and merge to `main`.

When the new version reaches `main` and the **CI** workflow (`.github/workflows/ci.yml`) passes on that push, the **Release** workflow (`.github/workflows/release.yml`) checks `CHANGELOG.md` and `package.json`, creates the tag `vx.y.z` on that commit, and publishes a GitHub release titled `vx.y.z` with that version's notes. A commit that fails CI is never released, and neither are pull requests into `main`. It does nothing when the tag already exists, so later pushes to `main` without a new version are safe. You can rerun it from the Actions tab: a manual run releases `main`'s newest commit, and only if CI passed on it. GitHub runs a workflow started by another workflow (`workflow_run`) only from the default branch, so a change to `release.yml` takes effect once it is on `main`. It is the only workflow that can write to the repository (`contents: write`). Don't create the tag by hand: the workflow skips a version whose tag already exists, so that version would get no release.

## Docker

For the first production deployment, routine deploys, rollback and secret rotation, follow [deploy/RUNBOOK.md](deploy/RUNBOOK.md). For uptime monitoring and alerts, see [deploy/monitoring/README.md](deploy/monitoring/README.md).

Each stack has its own private network for the app and PostgreSQL. The app also joins the external `proxy` network so a reverse proxy can reach it. PostgreSQL is not on `proxy`, so other stacks cannot connect to it. Every container on `proxy` can reach the app directly at `<project>-app:3000`, without going through the reverse proxy and its rate limits, and can set its own `X-Forwarded-For` header. Treat every container on `proxy` as trusted as the reverse proxy itself: attach only Nginx Proxy Manager and stacks you run and trust, and give other services their own network. If `proxy` does not already exist, create it once.

```bash
docker network create proxy
```

Give each stack a distinct Compose project name. On `proxy`, the app hostname is `<project>-app`, so a reverse proxy on that network can reach it at `<project>-app:3000`. On the stack's private network, the database hostname is `unewhaven-kb-db`. Each project uses its own `<project>_postgres-19-data` volume, mounted at `/var/lib/postgresql`, and its own `<project>_article-images` volume for uploaded images' files, mounted at `/app/data/article-images` in the app container. The image records are in PostgreSQL and the files on the image volume, so keep, move and back up the two volumes together (see [Uploaded images](#uploaded-images)).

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
ADMIN_ORIGIN=https://kb.newhaven.edu
ENTRA_TENANT_ID=replace-with-tenant-id
ENTRA_CLIENT_ID=replace-with-client-id
ENTRA_CLIENT_SECRET='replace-with-client-secret'
```

Compose builds the PostgreSQL image from `db/Dockerfile`. When PostgreSQL initializes a fresh database volume, it runs `db/schema.sql`, the full schema, then any `.sql` files in `db/migrations` in name order, then the selected seed. It does not run them again on an existing volume.

For production, set `POSTGRES_SEED_FILE=./db/prod-seed.sql`, as in the example above. That seed is empty on purpose: production starts with no topics or articles, and you load content afterwards with the admin JSON import, for example an export from dev (see [Bulk import and export](#bulk-import-and-export) and [deploy/RUNBOOK.md](deploy/RUNBOOK.md)). To start with content instead, point `POSTGRES_SEED_FILE` at your own SQL file that loads topics and articles. The seed runs last, so it can use any table or column from `db/schema.sql` and `db/migrations`, such as topic icons and additional article topics. Give each article a rich-text `body`, a Tiptap document like the one in `db/dev-seed.sql`: pages and the editor show only the body, and `body_text` is the plain-text copy that search uses. A top-level topic has a NULL `parent_slug`. The article editor uses existing topics. Use a path relative to the repository root and include the file in the Docker build context. For Git-based deployments, include the file in the branch that the deployment checks out. The default seed is `./db/dev-seed.sql`, whose sample article should not appear in production.

If an initialization file fails, PostgreSQL leaves a partly initialized volume and skips initialization on later starts. For a new stack with no data yet, remove the volume with `docker compose --env-file .env.prod -p unewhaven-kb-prod down --volumes`, fix the file, and start again.

Start each stack with its matching environment file and project name. Run these commands from a shell without exported database or port settings, since Compose gives shell variables precedence over the environment file.

```bash
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
docker compose --env-file .env.prod -p unewhaven-kb-prod up -d --build --wait
```

Each container keeps its log in Docker's `json-file` format and rotates it at 10 MB, keeping 5 files, so `docker compose logs` still works and logs cannot fill the disk. Each container also has a memory and CPU limit, 1 GiB and one CPU by default; set `APP_MEMORY_LIMIT`, `APP_CPUS`, `DB_MEMORY_LIMIT` and `DB_CPUS` in the environment file to change them. `docker compose` applies these limits without Swarm. `cpus` cannot be more than the host has, so lower it on a one-CPU host. A container that runs out of memory is stopped and restarted, so raise the limit if `docker inspect --format '{{.State.OOMKilled}}' <container>` reports `true`.

`--build` builds the app image once, without a database, using the `runner` target of `Dockerfile`. The container then runs only `node server.js`, so restarts do not rebuild. Run the same command again to deploy new code. The app also listens on host port `APP_PORT`, which defaults to 3080, on `127.0.0.1` only. Set `APP_BIND` to publish it on another address.

`Dockerfile` and `db/Dockerfile` pin their base images by digest, so a rebuild uses the same Node and PostgreSQL images until you change them. Dependabot (`.github/dependabot.yml`) opens weekly pull requests for new digests of both images (the tags carry only the major version), for npm packages, and for GitHub Actions. CI's database tests read the PostgreSQL image from the first `FROM` line of `db/Dockerfile`, so that line is the only place to change it. To update a digest by hand, replace it with the one `docker buildx imagetools inspect node:26-trixie-slim` (or `postgres:19-bookworm`) prints as `Digest`. New major versions are left out and need a planned upgrade.

### Nginx Proxy Manager

Attach Nginx Proxy Manager to the same external `proxy` Docker network as the app. For a project named `unewhaven-kb-dev`, use these settings in its Proxy Host. [Nginx Proxy Manager networking](https://nginxproxymanager.com/advanced-config/)

| Proxy Host setting | Value |
| --- | --- |
| Forward Scheme | `http` |
| Forward Hostname / IP | `unewhaven-kb-dev-app` |
| Forward Port | `3000` |

Use `<project>-app` for other project names. Configure public HTTPS in the Proxy Host's SSL tab. If production also uses Nginx Proxy Manager, turn on **Force SSL** and **HSTS Enabled** on its proxy host once HTTPS works, so browsers use HTTPS for later visits; any other production proxy needs HTTPS with HSTS too (see step 4 of the [production runbook](deploy/RUNBOOK.md#4-reverse-proxy)). Leave **HSTS Subdomains** off unless every subdomain of the host serves HTTPS. If Nginx Proxy Manager runs on a separate Docker host, set `APP_BIND` to an address on the app host that only the proxy host can reach, such as a private interface, and allow only the proxy host to that port in the firewall. Then use that address and the stack's `APP_PORT` instead. Docker's published ports bypass some host firewalls such as `ufw`, so filter in the `DOCKER-USER` chain or a network firewall. [Docker packet filtering](https://docs.docker.com/engine/network/packet-filtering-firewalls/)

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
| `/api/search` and the `/search` results page | 10 a second, burst of 50 between them | Search-as-you-type queries and full searches against PostgreSQL |
| `POST /api/article-views` | 10 a second, burst of 50 | Anonymous article view counts, one request per article page shown (see [Article views](#article-views)) |
| Every request other than `GET` and `HEAD`, except `POST /api/article-views` | 5 a second, burst of 20 | Server actions, such as the search form and admin saves, plus sign-out, image uploads, and imports |

Server actions post to whichever page is open, so the last limit matches the request method on every path rather than one location. View counts are left out of it and have their own limit: every reader on a shared campus address sends one with each article they open, and counting them with admin saves from that address could block the saves. A view refused with `429` is simply not counted; readers never see it. A search form submitted before JavaScript loads has no `Next-Action` header, so the header alone would miss it. Other `GET` requests, such as reading articles, are not limited. `GET /search?q=` is limited with the search dialog's requests because it runs the same uncached search for any query in its address.

`http_top.conf` defines the limits and is shared by every proxy host on one Nginx Proxy Manager instance. `advanced.conf` turns them on for one proxy host. Each Nginx Proxy Manager instance needs its own copy of `http_top.conf`. Production runs on a separate host and its proxy is not decided yet: if it uses Nginx Proxy Manager too, do the steps below on both instances; if it uses another proxy, write the same limits in that proxy's configuration. Set them up in this order. If the Advanced settings refer to zones that do not exist yet, the configuration check fails and Nginx Proxy Manager takes the proxy host offline.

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

   If it already has the `kb_` zones from an earlier setup, edit those lines to match `http_top.conf` instead of adding them again. Zones set up before the `/search` results page was limited have only the `/api/search` line in the `kb_search_client` map: add the `~*^/search/?$` line, then do step 2. Zones set up before view counts have no `kb_views` zone and a `kb_write_client` map keyed on `$request_method` alone: add the `kb_views_client` map and `kb_views` zone and replace the `kb_write_client` map with the one in `http_top.conf`, do step 2, and only then paste the new `advanced.conf` in step 3, which uses `kb_views`.

2. Check the configuration and reload Nginx Proxy Manager. Restarting its container also works.

   ```bash
   docker exec "$NPM_CONTAINER" nginx -t
   docker exec "$NPM_CONTAINER" nginx -s reload
   ```

3. As an Nginx Proxy Manager administrator, open the proxy host's **Edit → Advanced** tab, paste `advanced.conf` into **Custom Nginx Configuration**, and save. Saving reloads the proxy. Do this for each stack's proxy host. Proxy hosts on the same Nginx Proxy Manager instance share the zones, so a client's requests to all of them count together.

To test, send more requests than the burst allows. The command below sends 120 searches, 20 at a time, so they arrive faster than the limit. Sent one after another over HTTPS, they would be too slow to reach it. Roughly 50 to 70 return `200` and the rest `429`. Nginx Proxy Manager logs each rejected request as `limiting requests` in `/data/logs/proxy-host-<id>_error.log`. The test briefly blocks searches from everyone who shares your address, so run it from somewhere other than a busy campus network.

```bash
seq 120 | xargs -P 20 -I{} curl -s -o /dev/null -w '%{http_code}\n' "https://kb.newhaven.edu/api/search?q=test" | sort | uniq -c
```

Many readers on campus can share a few NAT addresses, and each address counts as one client. The search limit is set well above what one person types for that reason. If readers on campus get `429` responses or the error log shows rejections from a campus address, raise `rate` in `http_top.conf` and `burst` in `advanced.conf`, then repeat steps 1 to 3. There is no limit on reading pages, since one would block shared addresses first. The view count requests have a limit as high as search's for the same reason, and the app caps what one address adds to the counts (see [Article views](#article-views)).

The limits use the address that connects to Nginx Proxy Manager. Check the `[Client …]` addresses in `/data/logs/proxy-host-<id>_access.log`. If they show a load balancer, a CDN, or a Docker gateway such as `172.17.0.1` instead of visitors, every visitor shares one limit. If a load balancer or CDN sits in front of Nginx Proxy Manager, configure `set_real_ip_from` and `real_ip_header` for it. [nginx real IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html)

By default, Nginx Proxy Manager accepts an `X-Real-IP` header from any private address as the client address. A client on a private campus network could then choose its own address for each request. The `set_real_ip_from 127.0.0.1;` line in `advanced.conf` replaces that list for this proxy host, so Nginx Proxy Manager uses the connecting address. Replace it with your load balancer's or CDN's addresses if you have one. The app's search insights read the same address, so this also keeps one client from appearing as many.

### Standalone image

To build and run the production image without Compose, export `DATABASE_URL` for an initialized database. The build does not need it. The address must be reachable from inside the container, so use a hostname or IP other than `localhost`. Export `ADMIN_ORIGIN` and the `ENTRA_*` variables to enable admin sign-in. Mount a volume at `/app/data/article-images` for uploaded images, or they are lost with the container.

```bash
docker build -t unewhaven-kb .
docker run --rm --init -p 127.0.0.1:3080:3000 \
  --volume unewhaven-kb-images:/app/data/article-images \
  --env DATABASE_URL \
  --env ADMIN_ORIGIN --env ENTRA_TENANT_ID --env ENTRA_CLIENT_ID --env ENTRA_CLIENT_SECRET \
  unewhaven-kb
```

## Support links and "Contact the Help Desk"

`lib/site-links.ts` holds the site's own address and description and every support channel the public pages link to, so change them there and not in the pages:

| Constant | Used for |
| --- | --- |
| `SITE_ORIGIN` | The production site, `https://kb.newhaven.edu`: the base for relative URLs in page metadata (`metadataBase`), and the address of every URL in `/robots.txt` and `/sitemap.xml`. Dev uses it too; dev is internal-only, so search engines never see it |
| `UNIVERSITY_NAME` | "University of New Haven", the publisher in articles' structured data and the share image's first line |
| `SITE_NAME` | "University of New Haven Knowledge Base", the site name in link previews and their image's alt text. See [Link previews and structured data](#link-previews-and-structured-data) |
| `SITE_DESCRIPTION` | The home page's intro line, "Guides for your University account, campus Wi-Fi, printing, and classroom technology.", which is also the site's meta description, the description in link previews of pages without their own, and the text on the share image. Articles, topics with a description, Getting started pages and the accessibility statement use their own |
| `KACE_PORTAL_URL` | The KACE service desk portal (`https://supportservices.newhaven.edu/`): **Submit a ticket** in the **Contact the Help Desk** panel and on the home page |
| `IT_SUPPORT_URL` | The IT department's support page on newhaven.edu, which lists the other IT teams too: **Help Desk** in the navigation and footer, and **All IT support contacts** in the panel and on the accessibility statement |
| `SUPPORT_CONTACTS` | The teams to call or email, in the order they appear: the **Help Desk** for faculty and staff and **Student Technical Support** for students. Each has `audience`, `serves` (the same group as an article audience, `faculty_staff` or `students`), `team`, `phone`, `phoneOption`, `email`, `hours` and, for a walk-in desk, `location` |

Write each `SUPPORT_CONTACTS` value as it should appear, and copy changes from the IT department rather than guessing. The phone shows as "(203) 932-8324, option 4"; its `tel:` link dials the number alone, with `+1` added to a 10-digit number, and the caller then chooses the option. The email is a `mailto:` link. `hours` is one line in full words, such as "Monday to Friday, 8:30 a.m. to 4:30 p.m.", so screen readers read it well; leave it empty to show no hours line. `location` says where to find a team in person, such as "Maxcy Hall, Room 109" for Student Technical Support; leave it out, as for the Help Desk, when there's no walk-in desk. `components/SupportContacts.tsx` renders the list for both the panel and the accessibility statement.

The **Contact the Help Desk** panel (`components/NeedMoreHelp.tsx`) appears after every article, at the end of each getting started group page, when a search on the results page or in the search dialog finds nothing, and on the not-found and error pages. The home page has a simpler band (`HelpDeskBand`, in the same file) with the same heading and first line and only a **Submit a ticket** button. It links to the KACE portal, lists the two teams from `SUPPORT_CONTACTS` with their phone, email, hours and any location (after an article for students or for faculty and staff, the team that `serves` that audience comes first; see [Audience labels](#audience-labels)), and ends with **All IT support contacts**, the IT support page; links open in the same tab. In the search dialog the empty state scrolls on its own, so the search field and the footer stay in view. KACE can't pre-fill a ticket from a link, so the panel has a **Copy link to this page** button and asks visitors to paste the link into their ticket. Without clipboard access, for example on an `http://` address, it shows the address in a box to copy by hand. The search dialog, the search results page and the error page leave the button out, since there the page's link wouldn't help. The panel uses no database, so it renders in cached and prerendered pages.

The home page's **Common tasks** link to `studentsupport.newhaven.edu` pages when no published article matches. Those are fallbacks for the articles, not support channels, so they stay in `app/page.tsx`.

## Printing articles

Each article has a **Print** button beside its **Updated** line (`components/PrintButton.tsx`), a real button named "Print this guide" that opens the browser's print dialog; printing from the browser's menu gives the same result. The `@media print` rules at the end of `app/globals.css`, and the `print:hidden` classes where the site's parts are rendered, lay the page out for paper:

- **Left out:** the site header and navigation, the site footer, the service alert banner, the breadcrumb, the topic sidebar, **On this page**, **Related guides**, **Was this article helpful?**, the **Print** button, and the **Copy link to this page** button with its sentence. Related guides are links to other pages, which paper can't follow. The header, footer and alert banner are left out when any page of the site is printed, not only articles.
- **Kept:** an article's audience label ("For students" or "For faculty and staff"), and the **Contact the Help Desk** panel, tighter, since a printed guide is often used away from a screen, where the phone numbers and email addresses are the way to get help.
- **Tabs and accordions:** every tab panel prints one after another under its tab's label, and every accordion section prints open. All tab panels are in the page (`shouldForceMount` in `components/ArticleBody.tsx`); on screen the unselected ones are inert and hidden, so they stay out of view, out of the tab order and hidden from screen readers, as before. A closed accordion section's content was already in the page, hidden until opened. Until the page's scripts have run, as when they're still loading or one failed to load, a closed section comes from the server with a plain `hidden` attribute, which Tailwind's base layer hides with `!important`; a print rule in that same layer (`@layer base` after the `@media print` block) opens it, so it still prints open.
- **Links:** a web link's address prints in brackets after its text, except when the text is already the address, such as "www.example.com", and except on the leading parts of a link whose text changes style partway, so the address follows the whole link once. Links within the site, such as to another guide, print without an address.
- **Look:** black text on white with no backgrounds in either theme, at the page's full width with 1.5 cm margins. Tables wrap instead of scrolling, code wraps in a box, and steps keep their numbered circles as outlines. Steps, table rows, tables, callouts, code examples and images aren't split across pages where they fit on one, and headings stay with what follows them.
- **Footer:** the last line gives the guide's address on the production site (`SITE_ORIGIN`) and its **Updated** date, such as `https://kb.newhaven.edu/articles/<slug> · Updated Dec 20, 2026`.

## Accessibility

The site aims to meet WCAG 2.2 Level AA. The University is private, so ADA Title III and Section 504 apply rather than the ADA Title II deadline for public institutions; the statement page makes no legal claims.

**Accessibility statement (draft):** `/accessibility` (`app/accessibility/page.tsx`, linked from the footer) states the WCAG 2.2 AA goal, the known limitations and how to report a barrier: through the KACE portal, by calling or emailing the teams in `SUPPORT_CONTACTS`, or through the IT support page, all from `lib/site-links.ts`. Its wording is still a draft: the University's accessibility office hasn't signed it off, so have it reviewed before prod. It was last reviewed on December 23, 2026, and ends with "Last reviewed Dec 23, 2026." That date is `LAST_REVIEWED` in `app/accessibility/last-reviewed.ts`, a `"YYYY-MM-DD"` day shown in the site's date format (`shortDate` in `lib/date-format.ts`), so it reads as the same day in every time zone. Update it after each later review of the wording, including the accessibility office's sign-off, and drop "(draft)" from this heading once that's done.

What the public pages do:

- Code blocks in articles take keyboard focus (`tabIndex=0`, `role="region"`, named "Code example" or "Code example (language)"), so long lines that scroll sideways can be scrolled with the arrow keys.
- Each set of content tabs is named after the heading before it, such as "Install the app tabs", with a number added when two sets follow the same heading, or "Article tabs 1", "Article tabs 2" when no heading comes before it. A heading inside a tab or accordion section only names tab sets in that section. Editors: put a heading before each tab set so screen reader users hear a useful name.
- Only the selected tab's panel is shown and exposed to screen readers. The other panels stay in the page for printing, but are inert and hidden, so they can't take focus or be read until their tab is chosen.
- Tables render as a plain HTML `<table>` whose first row is a header row (`<th scope="col">` in a `<thead>`). Each table sits in a region that takes keyboard focus (`tabIndex=0`, `role="region"`), so a wide table can be scrolled sideways with the arrow keys. The region is named after the heading before it, such as "Compare plans table", or "Article table 1" when no heading comes before it, numbered in the same way as tab sets.
- Articles don't store image sizes, so the page can't reserve each image's exact space before it loads. Images scale down with `max-width: 100%` and `height: auto`, which never distorts them, and load lazily before they scroll into view, so most of the movement happens below what the visitor is reading. Uploads record their width and height in `article_images` (some images uploaded before 0.7.0 have none), but article bodies and pages don't use them yet; that needs editor, renderer and import format changes, and HTTPS image links would still have no size.
- After a search from the search page's form or **See all results** in the search dialog, focus moves to the result count, a heading such as "3 articles match “vpn”", so screen readers read it. Opening a search link directly doesn't move focus.
- When a search lists one audience's guides first, the note that says so is a polite status message and also describes the result count, so it is read when the count takes focus. In the dialog it is part of the announced result count.
- The error and not-found pages use the same `kb-*` colors as the rest of the site in both themes. The measured contrast ratios are in `app/error-styles.ts`.

`tests/accessibility.test.tsx` runs [axe-core](https://github.com/dequelabs/axe-core) (pinned in `devDependencies`) on article bodies with code, tabs, accordions, alerts, images, lists, tables and links, on the search dialog with results and with no matches, on the **Contact the Help Desk** panel, the **Was this article helpful?** widget (`tests/article-feedback.test.tsx`), the service alert banner (`tests/site-alert-banner.test.tsx`), the **Print** button (`tests/print-view.test.tsx`), the footer, the not-found page and the accessibility statement. jsdom has no layout or styles, so these checks skip color contrast, and they can't tell whether something scrolls or is visible. Check contrast, zoom to 400% and screen reader output by hand when the design changes.

## Knowledge base administration

Open `/admin` to sign in with Microsoft. The knowledge base creates or updates the account in PostgreSQL at successful sign-in. It identifies each account by its Entra tenant ID and object ID, and reads permissions from the Entra ID token.

| Entra app role value | Permissions |
| --- | --- |
| `KB.StudentWorker` | Sign in, see the **Articles** dashboard, reader feedback and view counts, create articles as drafts (from a template or by duplicating an article), edit drafts and working drafts, upload images, preview, restore a revision into the draft, discard a working draft that they started and nobody else has saved, and **Submit for review**. Student workers can't publish or unpublish, mark articles reviewed or change review owners and dates, or manage topics or the **Getting started** page, and don't see the administrator sections. See [Review before publishing](#review-before-publishing) |
| `KB.Editor` | Create and edit articles and topics, change article URLs, save drafts, publish and unpublish, publish or return student workers' submissions, and add, edit, reorder, publish and unpublish **Getting started** groups. Editors can't delete articles, topics, getting started groups or alerts |
| `KB.Admin` | All editor permissions plus move articles to the trash, restore them, and delete them permanently (**Trash**), delete topics and getting started groups, view users and article attribution, see search insights, manage search synonyms (**Search synonyms**), post service alerts, see the audit log (**Activity**), import and export content (**Import / Export**) |

Someone assigned more than one of these roles gets the one with the most access: `KB.Admin`, then `KB.Editor`, then `KB.StudentWorker`. Roles are read at each sign-in, so a change in Entra takes effect at the person's next sign-in, and the audit log records it. Every action and admin page checks the role on the server; the admin area also hides what a role can't use and says why. To add the student worker role to an existing app registration, see "Adding the student worker role" in [deploy/RUNBOOK.md](deploy/RUNBOOK.md#adding-the-student-worker-role).

### Admin menu

Every signed-in admin page has the same grouped menu (`app/admin/admin-nav.ts` lists the pages and groups; `AdminFrame` in `app/admin/shell.tsx` draws it):

| Group | Pages |
| --- | --- |
| Content | **Articles**, **Topics**, **Getting started**, **Trash** |
| Search | **Search insights**, **Search synonyms** |
| Site | **Service alerts** |
| Administration | **Users**, **Activity**, **Import / Export** |

Each role sees only the pages it can use, and a group with none of them isn't shown: editors get **Articles**, **Topics** and **Getting started** under **Content**, and student workers only **Articles**. The signed-in name, role and **Sign out** come after the links. The current page is marked with `aria-current="page"`, a shaded background and a bold label. **Version history** isn't in the menu: the version line at the end of each admin page links to it.

From 64rem (1024 pixels) wide the menu is a 14rem column to the left of the page that stays in view while the page scrolls, and the site's frame widens from 76rem to 88rem on admin pages, header and footer included, so the page beside the menu keeps its room. The width comes from the page's frame (`AdminPage`), which is in the page's prerendered shell, so the header and footer don't move when the page's content streams in; the sign-in page has the wider frame too, with its card centred. Narrower than that, the menu is one **Menu** button above the page that names the current page and opens the same grouped list under it, with 44-pixel rows; it closes when a link is followed, and Escape closes it and returns focus to the button. Its links and **Sign out** are also 44 pixels tall on touch screens of any width. The sign-in page has no menu.

The article editor puts **Article settings** beside the body only when its form is at least 58rem wide, so the body keeps room to write in: beside the menu, that is from about 75rem (1200 pixels); narrower, **Article settings** goes under the body. From 64rem the editor's bottom **Save** bar spans the page's column, clear of the menu.

Article URLs are set in the editor. When the URL of a published article changes, its previous URL redirects permanently to the new one. Still update links that used the previous URL. Editors and administrators use **Topics** in the admin menu to manage topics and subtopics; student workers choose topics in the editor but don't see **Topics**. Before deleting a topic, reassign its articles and move or delete its subtopics, and restore or permanently delete any article in the trash that still uses it.

On each topic or subtopic, choose an icon for its public listing. Topics use the open-book icon until an editor or administrator chooses another.

An article has one primary topic for its breadcrumb and can also appear under additional topics or subtopics. The editor supports labeled content tabs, tables, HTTPS image links, and PNG, JPEG, GIF, and WebP uploads up to 5 MiB. Uploads are compressed and their location and camera data removed (see [Uploaded images](#uploaded-images)), and become public when used in a published article. An upload that no article, working draft, or revision uses is removed after 24 hours, so save the article after uploading an image. If an upload was removed while the editor was open, the save says so; remove the image and upload it again.

**Templates:** a new article's body can start from a template: **Start from a template**, above the body, offers **Blank**, **How-to** (Before you start, Steps, If it didn’t work), **Troubleshooting** (Symptoms, Cause, Fix, Still stuck), **Known issue** (a warning alert, then Who is affected, Workaround, Status) and **FAQ** (an accordion of questions and answers). Each fills the body with headings, lists and generic placeholder text, such as "Step one.", to replace before publishing; nothing in them is specific to the University. Choosing another template replaces the body while it is still untouched, and a body that is just a template doesn't count as an unsaved change. Once the body is edited the templates are disabled, so typed work is never replaced, until the body is cleared. The templates are fixed in `lib/admin/article-templates.ts` and pass the same checks as a save; existing articles don't show them.

**Duplicate:** **Duplicate**, in the editor's **Publication** card and in each row's **More actions** menu on the **Articles** dashboard, copies an article into a new private draft called "*title* (copy)" at the first free URL of `<slug>-copy`, `<slug>-copy-2` and so on, and opens it in the editor. It copies the title, summary, primary and additional topics, body, search keywords and related guides of the working draft if there is one, otherwise of the article itself, and its dialog says which. Unsaved edits in the editor aren't copied; the dialog warns about them. If the article or its working draft changes after the page loaded, Duplicate refuses and asks you to reload, so it never copies something other than what the dialog described. The copy starts its own history: it gets one revision, you as its author, and no review owner, due date, last review, review request, old URLs, feedback or earlier activity. Uploaded images are shared with the original by ID, not copied, and stay as long as any article, working draft or revision uses them. Every role can duplicate, student workers included, since the copy is never published. **Activity** records **Article duplicated** with the original's title and URL slug and which version was copied.

**Pasting and dropping screenshots:** paste an image file (for example a screenshot copied with the Snipping Tool or macOS's screenshot shortcut) or drop one onto the article body. The image panel opens with the file and moves focus to **Alt text**; select **Insert image** to upload it through the same route, types and 5 MiB limit as **Upload file**, and the image goes where it was pasted or dropped. Nothing is uploaded or inserted until alt text is entered, and **Cancel** or Escape discards the file. One image at a time: pasting or dropping several files shows a message and the file picker instead of uploading them. Content copied with HTML, such as a web page, a Word document or a spreadsheet, is pasted as HTML even when the clipboard also holds a picture of it, so its images follow the address rules below. An image pasted or dropped inside a code block or table goes after it.

**Tables:** **Insert table** adds a 3 × 3 table with a header row. With the cursor in a table, **Table options** adds or deletes rows and columns, toggles the header row and deletes the table. Tab moves to the next cell and, after the last cell, leaves the editor. Cells hold text paragraphs only (no images, lists or nested tables), and merged cells aren't supported: a pasted table's merged cells are split into single cells, list items in its cells become paragraphs, and its images are left out. A save or import is refused, with the table's number, unless every table has a header row with text in each header cell and header cells only in that row, at least one row below it, the same number of cells in every row, no merged cells and at most 12 columns. Column widths and alignment aren't kept. Table text is included in search and the reading time.

**Search keywords:** **Search keywords**, in the editor's **Article settings**, lists other words people search for that the article's title doesn't use, such as a product name or an everyday name for a service, separated by commas or new lines. Use up to 20, each up to 40 characters; spaces are tidied and repeats dropped, ignoring case. Readers never see them: they aren't on the page, in its metadata or in the sitemap. Search finds the article by them, and they go through drafts like the rest of the article: a live article's keywords change when its working draft is published, the publication review and revision history show them, revisions keep them and restoring one brings them back, **Duplicate** copies them, and content export and import carry them. The **Articles** dashboard's search matches them too. See [Search keywords and synonyms](#search-keywords-and-synonyms).

**Related guides:** **Related guides**, in the editor's **Article settings**, picks up to 5 other articles to list after the article's body, in the order chosen. **Add a related guide** searches every article not in the trash by title, drafts included (marked **Draft**), and never offers the article itself; each chosen guide has **Move up**, **Move down** and **Remove**. On the public page, **Related guides** comes after the body and before **Was this article helpful?**, so the **Contact the Help Desk** panel stays last, as a list of links with each guide's title and summary. Only published guides are listed: a chosen draft appears once it is published, and one moved to the trash disappears (the editor says which chosen guides readers won't see) but stays chosen, so it comes back if it is restored and published. When none of the chosen guides can be listed, including when none are chosen, the page lists up to 5 other published guides from nearby instead, most recently updated first: those in the article's primary topic (or subtopic), then those anywhere in its top-level topic, subtopics included. With nothing to list, the section isn't shown. Related guides go through drafts like topics: a live article's list changes when its working draft is published, the publication review and revision history show them by title and in order, revisions keep them and restoring one brings them back, and **Duplicate** copies them. A chosen guide that is renamed stays chosen under its new URL slug, and one deleted permanently from the trash is removed from every list. Renaming a guide doesn't change the articles that chose it, so an editor who had one of them open still sends the guide's old slug when saving; the save follows the old URL's redirect to the guide's new slug. A guide renamed before it was ever published has no redirect, so a save naming its old slug, or a guide deleted since the page loaded, is refused with a message to remove it, save and reload. **Activity** records changes to them by URL slug. Content export and import carry them as `relatedSlugs`. The live article's picks are rows of `article_related_guides`, and working drafts and revisions keep theirs in a `related_slugs` column (migration `021`); a trigger on `articles` keeps those columns current when a guide is renamed or deleted. The public list is cached with the article pages and refreshed whenever an article is published, unpublished, renamed or moved to the trash, or a topic changes (`getRelatedGuides` in `lib/data/articles.ts`).

Every image needs alt text that describes it. An uploaded image pasted or entered by its full address on this site (`ADMIN_ORIGIN`) is stored as `/api/article-images/<id>`. Other addresses on this site can't be used as images. Links must start with `https://`, `http://`, `mailto:`, `/`, or `#`; the editor drops pasted links of other kinds, and a save that still has one names the link to change. Web and email addresses typed or pasted as text still become links, such as `www.newhaven.edu` to `http://www.newhaven.edu` and `help@newhaven.edu` to `mailto:help@newhaven.edu`.

The review owner must be an editor or administrator, since only they can mark an article reviewed, so the **Review owner** list offers only them, plus the current owner if their role has changed since. Student workers see the owner's name but not the list.

**Review follow-through** is on the **Articles** dashboard only: there are no reminder emails or Teams messages. **Due for review** lists articles whose review date is today or past (Connecticut time). Editors and administrators also get **My reviews**, with a count, which is **Due for review** together with the **Owner** filter set to themselves; select it again to turn off those two filters (the status tab, search and sort stay as they are). **My reviews** and **Due for review** are filled, bold and ticked while they're on. If a status tab hides all of your reviews, the empty list says so and offers **Show all statuses**, and **Show all articles** clears every filter. A plain visit to `/admin`, with no filter, sort or search in the address, opens on **My reviews** for an editor or administrator who owns at least one article that is due or overdue; anyone else, or any address with a filter, opens as before. Student workers don't get **My reviews**, since they can't be review owners. The **Last reviewed** column, on the table and on phone cards, shows when each article was last marked reviewed, and sorts oldest first with never-reviewed articles at the top. The editor's **Review schedule** card shows the review owner, the due date and **Last reviewed**. Who marked an article reviewed shows only to administrators, like an article's author and last editor. None of this appears on public pages.

Changing an article's content doesn't send its review owner or due date, so someone marking the article reviewed in the meantime doesn't block the save. If both of you change the review settings, the editor keeps your edits and offers **Undo review changes**, so the rest can still be saved. Changing only the review owner or due date saves them directly: a published article gets no working draft, and an unpublished one gets no new revision and keeps its last editor.

Admin sessions last an hour. If a save, image upload, import, export, or another admin action fails because the session ended, the message includes a **Sign in again** link that opens sign-in in a new tab. Sign in there, then come back and try again: the editor keeps unsaved edits. The article, topic and service alert forms ask before leaving with unsaved edits, including when you sign out, and **Move to trash** warns that unsaved edits will be lost. A success message, such as "Saved", shows once: reloading the page or opening its address again doesn't bring it back. Signing out always clears the session cookie, even if the database can't be reached.

Revision history lists the 50 most recent revisions of an article. Draft saves by the same editor within 10 minutes of each other are merged into one revision, for up to an hour after that revision's first save. Intermediate states inside a merged revision are not kept. The admin article pages show first publication and last edit dates when available. Only administrators can see the author and last editor.

### Articles table: row actions, columns and widths

**Row actions:** each row of the **Articles** table has an **Edit** link and a **More actions** button (named "More actions for *title*") that opens a menu with the rest, in this order: **Mark reviewed** (editors and administrators), **Duplicate** (every role), **View live page** (published articles only; it opens the public page) and, set apart and in red, **Move to trash** (administrators). Each item opens the same dialog, confirmation and messages the action always had, and when the dialog closes, focus goes back to **More actions**. **Mark reviewed** closes once the review is recorded, and the list says "Review recorded." The menu works with the keyboard: Enter or Space opens it, the arrow keys move and Escape closes it. On phone cards the buttons and menu rows are 44 pixels tall. Other admin tables keep their buttons, which are few or labelled (**Service alerts**' **End now** and **Delete**, **Trash**'s **Restore** and **Delete permanently**). **Getting started** keeps its four too: **Move up** and **Move down** are pressed one after another and keep focus on the button pressed, which a menu would undo.

**Columns:** **Columns**, in the table's toolbar, chooses which columns show. **Article** and **Actions** always show; administrators can also hide **Author**, which the other roles don't have. Its **Views** are sets of columns: **Default** (every column), **Publishing** (status, author and dates: **Last reviewed** and **Views (30 days)** hidden) and **Upkeep** (status, reviews and views: **Author**, **First published** and **Last edited** hidden). **Reset to default** brings back every column and the default widths. A view or reset leaves a column the person doesn't have as it was, so an editor choosing **Upkeep** doesn't hide **Author** for an administrator who uses the same browser later. Hiding the column the list is sorted by keeps the sort, since it's in the address, and a line above the table says "Sorted by *column*, *direction*. That column is hidden." with a button to show it again, which then moves focus to that column's sort link.

**Widths:** drag the left edge of a column heading, its border with the column before, to resize the column, or tab to the edge (a separator named "Resize *column* column") and use Left and Right to move it 16 pixels (Left widens the column), Home and End (narrowest and widest) and Enter to go back to the default width; double-clicking the edge does that too. The handle is on the left because **Article**, the first column, takes up the difference, so that's the edge that moves; while the table is wider than its card, it scrolls as you drag to keep the edge under the pointer. Column headings are named by their label alone, so a screen reader doesn't read the separator's width with every cell. **Columns** also has **Narrower** and **Wider** buttons for each column, so widths never need dragging, and **Reset column widths**. Each column has a minimum, so its heading stays readable. **Article** takes the space the other columns leave and can't be resized itself, and **Actions** has a fixed width. When the columns need more room than the page has, as beside the admin menu in windows narrower than about 1440 pixels, the table scrolls sideways inside its card, with a shaded edge while columns are out of view, instead of squeezing the columns or scrolling the page. **Actions** stays in view at the right edge while the other columns scroll under it, so every row's **Edit** and **More actions** are always in reach. **Trash** has resizable columns too, under **Column widths**. The other admin tables have few columns and fit, so they don't.

The column view is for the table layout, 52rem (832 pixels) wide and up. Phone cards keep their own short set of details whatever columns are chosen, and don't show **Columns** or the resize handles: hiding a column there would only hide a detail the card already keeps short, and a phone's browser has its own cookie anyway.

**Where it's kept:** in a cookie per table and per browser, `kb-admin-articles-view` and `kb-admin-trash-view`, limited to `/admin`, kept for a year, `SameSite=Lax` and `Secure` on HTTPS. A value looks like `v1.h-author-views.w-status:160`: a version, the hidden columns and the widths chosen, in pixels. It holds no personal data and nothing is stored on the server; the default view removes the cookie. The server reads it when it renders the page, so the table appears with the chosen columns and widths straight away. A value it can't read, from another version, or naming a column the table doesn't have is ignored, and widths are kept within each column's limits (`app/admin/table-view-state.ts`). The tables and their columns, presets and widths are in `app/admin/table-views.ts`, and the controls in `app/admin/table-view.tsx`, which other tables can reuse.

### Review before publishing

Student workers' changes are published only after an editor or administrator approves them. Editors and administrators publish directly, as before.

- **Submitting:** in the editor, a student worker's **Review and publish** button is **Submit for review**. It opens the same review dialog, with the changes to the live version and a preview, and ends in **Submit for review**, which saves the changes (as a draft, or a working draft of a published article) and marks them **Awaiting review**. A new article can be submitted straight away. Saving more changes while awaiting review keeps it awaiting review, and the reviewer sees the latest saved version. The student worker who submitted can **Withdraw submission** from the editor.
- **Reviewing:** the **Articles** dashboard has an **Awaiting review** tab with a count, and a status chip on each submitted article's row with who submitted it and when. The editor shows "Submitted for review by *name* on *date*". Editors and administrators can edit the changes first, then open **Review and publish** and either publish them, through the normal publish, which ends the request, or choose **Return with note**. The note is required, up to 500 characters, and is shown to the student worker at the top of the editor until they submit again or the working draft is discarded. Returned articles show **Returned with a note** on the dashboard and aren't counted as awaiting review.
- **Notifications:** none. Reviewers check the **Awaiting review** tab; there are no emails or Teams messages.
- **Audit log:** submitting, withdrawing and returning are recorded on **Activity**. A return records the note's length, not its text, which stays with the request. Publishing a submission is recorded as **Article published**, naming who submitted it.
- **Storage:** each article has at most one request, in `article_review_requests` (migration `019`), which keeps who submitted it and when and, once returned, who returned it, when and the note. Publishing or discarding the working draft deletes it. A request on an article in the trash comes back if the article is restored. Requests are workflow state, so content export leaves them out, and import neither reads nor needs them. An import that changes an article with no working draft replaces the changes that were submitted, so it ends the article's request, published or not, and **Activity** records "Ended the review submission", naming who submitted it. A request about a working draft is kept, since imports keep working drafts.
- **Discarding:** a student worker can discard a working draft only if they started it and nobody else has saved it since (`sole_editor_id` on `article_working_drafts`, migration `019`). Saving someone else's working draft, or restoring a revision into it, doesn't make it theirs to discard. Working drafts started before migration `019` can be discarded only by editors and administrators.

Administrators can open **Admin → Users** to see accounts that have signed in to the knowledge base. A user’s page shows their last sign-in and the articles they authored or are listed as the latest editor of, including drafts.

### Uploaded images

Uploaded images are served from `/api/article-images/<id>` and stored in two parts: a row in the `article_images` table with the image's type, size in bytes, SHA-256 checksum and width and height, and a file named by the image's ID in the image directory (`ARTICLE_IMAGE_DIR`; the `article-images` volume in Compose), in a subdirectory named by the ID's first two characters. The database stays small, and its backups with it. Only `lib/article-image-store.ts` reads and writes the files: to serve images from an object store or CDN later, replace that module's store and keep the rest, including the image addresses, which articles store.

Each upload is decoded and saved again on the server before it is stored (`lib/admin/image-processing.ts`):

- **Metadata removed:** EXIF, GPS location, XMP, IPTC and colour profiles are dropped, so a phone photo doesn't publish where or with what camera it was taken. Colours are converted to sRGB first.
- **Upright and resized:** photos are turned upright from their EXIF orientation, and anything wider than 1,600 pixels (about twice the article column) or taller than 6,400 is scaled down to fit. Smaller images are never enlarged. A PNG or GIF is scaled down only if that makes the file smaller: scaling a screenshot adds in-between colours along the edges of its text, which can double the file and blurs the text, so a typical 1920 × 1080 screenshot stays full size.
- **Same format:** JPEG is saved at quality 80 (mozjpeg), PNG losslessly at the highest compression with no colour reduction, so screenshot text and gradients keep their exact pixels (with and without adaptive row filtering, keeping the smaller), WebP at quality 82, and GIF with its own palette. Animated GIFs and WebPs keep every frame.
- **Kept as uploaded** only when saving again would make the file no smaller and change nothing else: no resize, no rotation, and nothing in the file but the image. sharp doesn't report every place a file can hide text, such as GIF comments and XMP extensions, JPEG comments and unusual segments, unknown PNG chunks and bytes after the image's end, so the app checks the file's structure itself and allows only the parts needed to show the image (and a few colour and density settings). Anything else, including anything it doesn't recognise, means the saved-again copy is stored, even if it is slightly larger.
- **Refused:** a file that doesn't decode as the type its first bytes claim, such as a truncated file or one with a renamed extension ("This image couldn't be read."), and an image over 50 megapixels ("This image has too many pixels."), which is checked before decoding. sharp decodes every frame of an animated GIF or WebP, so the limit counts all of them: an animation may have up to 50 megapixels across its frames, such as 100 frames at 800 × 600, or 150 at 640 × 480, and a longer one is refused with "This animation is too large." Images are processed one at a time with one thread, which keeps an upload to a few hundred MB of memory in the 1 GB container.
- **If sharp can't load,** uploads fail with "The image could not be uploaded." and the log shows `Article image processing failed.`, but the rest of the site, including saving articles and serving images, keeps working. sharp's prebuilt Linux x64 binaries need a CPU with x86-64-v2 (SSE4.2 and POPCNT), which every server CPU of the last decade has, but a virtual machine shows its guest only the CPU type it is set to: Proxmox's older `kvm64` and `qemu64` defaults, and VMware hosts with a low EVC baseline, hide those instructions. Use the `host` CPU type or `x86-64-v2` (or later) for the VM.

In tests with generated images, a 12-megapixel phone-style photo with GPS data went from 3.1 MB to 144 KB (1600 × 1200), a 1600 × 1200 photo shrank by half, a 2880 × 1800 Retina screenshot by 30% (scaled to 1600 × 1000), and 1920 × 1080 PNG screenshots, kept at full size, by 4% to 44%, depending on how well the screenshot tool had compressed them. Processing took well under a second each.

Images uploaded before 0.7.0 were stored in the database. On its first start, a new release moves them to the image directory, a batch at a time, without compressing them again: browsers keep an image by its ID, so an ID's bytes never change. Those images keep their original size and metadata. Until an image is moved it is served from the database, so the site works throughout. The server logs one `Checked the article image store.` line at each start, with the directory, whether the app could write to it (`writable`), how many images it moved and `movingDone`.

A file is written before its row and removed only after its row is deleted. Each file, and the directory entry that names it, is flushed to disk before its row is committed, so a power cut just after an upload, import or move can't leave a row whose file is empty or missing. Unused images are removed as described above, and a sweep removes files that no row describes and that are more than a day old, which an upload or import that failed after writing its file leaves behind. Both run at startup and after uploads. If a row's file is missing, for example because the image volume was restored from an older copy than the database, the image route answers `404` and logs `An article image's file is missing from the image store.`, and an export that uses the image is refused.

The sweep is skipped while `article_images` is empty, as it is in a new database waiting for a restore, so starting the app before restoring the database doesn't delete the image files.

**Backups** need both the PostgreSQL volume and the image volume, taken together. A database copy newer than the image copy has rows without files, which show as missing images; an image copy newer than the database has extra files, which the sweep removes once they are a day old.

### Reader feedback

Each published article ends with **Was this article helpful?** and **Yes** / **No** buttons. After **No**, the visitor can pick one of four fixed reasons (out of date, the steps didn't work, hard to follow, not what they needed) or send without one. There is no text box, so nobody can type a password, a student ID or other personal details into it. The answer goes to a server action; the article page stays cached and nothing is revalidated.

The **Articles** page in the admin area (the dashboard) ends with **Reader feedback** for the last 30 days, for every admin role: a **Least helpful** list of up to 10 articles with answers on at least 5 reader-days and at least one **No**, with the reasons given, and the helpful percentage, counts and reader-days of the 50 articles with the most answers. Reader-days count the distinct client network addresses that answered an article each day, summed over the 30 days: people who share a campus address count once a day, and one address answering on three days counts three times. So one address can't put an article on the list by answering **No** several times in one day, but the count isn't a number of people, and the list is a signal for editors to look at the article, not proof (see the limits below). Article titles link to the editor. If the counts can't be loaded, the report says so and the article list still works.

Each browser answers once per article per day: after an answer is recorded, the widget stores the UTC day in the browser's `localStorage` (one key per article), and on that day it shows "You already answered for this article today" instead of the buttons. The check happens after the page loads, so the cached page stays the same for everyone. If the browser blocks storage, the widget simply asks again. A tab that is already showing the reasons after **No** when another tab answers keeps them, so it can still send one more answer. The server doesn't decide who already answered, because many readers on campus share one NAT address. It only bounds what one address or a flood of addresses can do:

- Each address counts for at most 10 answers per article per day. A busy shared NAT address can have more readers than that answering one article in a day; their answers past 10 are dropped and nobody is told, so such an article is undercounted.
- Each article counts at most 200 different addresses per day. An address that first answers after that is dropped for the day, while addresses already counted keep counting up to their own 10. So a script needs 200 addresses in one day to keep new readers out, and can add at most about 2,000 answers to an article in a day.
- The **Least helpful** list needs at least 5 reader-days (`FEEDBACK_MIN_SAMPLE`), so one address can't put an article there within a single day, though it can still add up to 10 of an article's answers each day. Anonymous answers can't do better than that: one address answering on 5 different days, an address counted again after the app restarts (which forgets the day's addresses), or someone with many addresses, such as an IPv6 range, can still list an article. Treat the list as a signal to check an article, not proof. The reader-days column shows when a few addresses gave most of the answers.

Dropped answers still get the normal thank-you. The caps are in `lib/data/article-feedback.ts`.

### Article views

Each published article page counts anonymous views, which only the admin area shows. There is no public "popular guides" list.

**How a view is counted:** after the page has loaded and is shown, the browser sends one `POST /api/article-views` with the article's URL slug (`components/ArticleViewBeacon.tsx`), with `navigator.sendBeacon`, or a `fetch` with `keepalive` where that isn't available. A page opened in a background tab, or prerendered, counts only once it's shown, and switching back to its tab later doesn't count again. Each link followed to an article within the site counts it, even an article the reader read a few pages ago, but **Back** and **Forward** don't count it again, as a browser restoring a page from its back/forward cache doesn't run its scripts again (unless Next.js has dropped the page from the last few it keeps, when it is counted as a new visit). Links within the page, such as the outline's, don't count. The component tells a new visit from a restored one by the router's `bfcacheId`, since Next.js keeps recent pages alive and restores them on links as well as on **Back** and **Forward**. Nothing happens while the server renders the page, so article pages stay cached, and a reader without JavaScript isn't counted. The route answers `204` whether or not it counted the view, `400` for a body that isn't a view, and `204` too if the database is down, logging `An article view could not be recorded.` at most once a minute; the reader never waits for it or sees an error.

**Not counted:**

- Anyone whose browser has an admin session cookie, so staff checking their own articles don't add views. Only the cookie's presence is checked, without the database, so a browser whose session expired but still has the cookie isn't counted either.
- Browsers with [Global Privacy Control](https://globalprivacycontrol.org/) on: the page doesn't send the request, and the route ignores requests with `Sec-GPC: 1`. Counting is anonymous, so this isn't required, but it respects a visitor who asked not to be tracked. Do Not Track is retired and isn't checked.
- Likely bots and scripts, by a rough match on the user agent (crawler, preview, headless browser and HTTP library names, or none at all). Most crawlers don't run the page's script anyway. The user agent is read only at request time and never stored.
- Requests that another site's page sends, which the browser marks with `Sec-Fetch-Site`.
- Unpublished, trashed and unknown articles.
- Past the per-address caps: each network address counts at most 100 views of one article and 1,000 views in all per Connecticut day. Readers on campus share a few NAT addresses, so the caps are set well above what one person does, and only stop one address from inflating an article; views from a busy shared address past them are dropped without notice, so such an article is undercounted. The caps use the same client address and keyed hash as reader feedback, kept only in the app's memory for the day; a restart forgets them. The caps are in `lib/data/article-views.ts`.

**Where counts show:** the **Articles** dashboard (`/admin`), for every admin role, has a sortable **Views (30 days)** column, most viewed first, on the table and on phone cards (and in the phone **Sort by** menu), with **Last 7 days:** and that week's views under each count as a short trend. **Reader feedback** shows each article's views over the same 30 days beside its answers. Days are Connecticut days. If the counts can't be loaded, the column and the feedback tables say **Not available** and the article list still works.

**What is stored:** one row per article per Connecticut day in `article_view_daily`, holding only the count. No IP address, client hash, cookie, user agent, account, referrer or time of day is stored, so the counts can't be traced to a person or a visit. Counts older than 400 days are deleted with the first view recorded each day and whenever the dashboard is opened. Renaming an article keeps its counts, moving it to the trash keeps them, and deleting it permanently deletes them. Content export doesn't include view counts, like feedback counts.

### Search keywords and synonyms

Search (`lib/data/search.ts`) matches whole words in an article's title, search keywords, summary and body with PostgreSQL full-text search, then word beginnings in the title and summary. Results are ranked with the title and keywords weighted highest, then the summary, then the body. Keywords get the title's weight because an editor adds one to say "this is the guide for that word", which is the same signal as a title. They are capped at 20 per article and only editorial accounts can set them, so one article can't crowd out others by repeating words. The weights live in the `search_document` column, which PostgreSQL works out from the article itself (`db/schema.sql`), so a change applies to the next search.

**Synonym groups** list words that mean the same thing to people searching, such as `wifi, wi-fi, wireless, wi fi`. When a search finds fewer than a full set of results and one of its words, or a run of its words, is a term of a group, it also looks for the group's other terms, and lists what they find after the articles that matched what was typed. Searches with quotes or a leading `-` are taken as typed. Terms match whatever their case, dashes or punctuation around words, so "Wi-Fi" in a search matches the term `wifi`, and a term of several words matches only those words in order. Use groups for words that mean the same across many guides, and an article's search keywords for a word that belongs to one guide.

Administrators manage the groups on **Admin → Search synonyms** (`/admin/search-synonyms`): add, edit and delete groups of 2 to 10 terms, each up to 40 characters, separated by commas, up to 200 groups. Terms are stored normalized like a search (lower case, dashes as `-`, punctuation around words removed). Migration `020` replaced the two groups that used to be built into the app with the same two groups in the `search_synonym_groups` table, added only when the table is created, so a group an administrator deletes doesn't come back. They keep the same words, but now behave like any other group: each of their terms brings the group in, including phrases such as "wi fi" and "two factor authentication", which the built-in groups only searched for. Search reads the groups through a cache that saving a group refreshes at once. If they can't be read, search carries on without them and the server logs the error at most once a minute. **Activity** records each group added, changed or deleted with its terms, and links to the group while it exists. Editors and student workers don't see the page, and its actions refuse them.

**Audience words** (`lib/search-audience.ts`): a search that names one audience, in the search dialog or on the results page, lists that audience's guides first. The words are whole words in any case: `student`, `students`, `student's` and `students'` for students; `faculty`, `staff`, `employee`, `employees` (and their possessives), `faculty-staff`, `faculty/staff` and "faculty and staff" for faculty and staff. Words that only contain one, such as "staffing", "studentship" or "student-worker", are ordinary words, and so are words inside a quoted phrase (`"student loan"`) or excluded with `-`. A search that names both audiences picks neither. When one is picked and no **Audience** filter was chosen (`searchGuides` in `lib/data/search.ts`):

- Guides only for the other audience are left out, as the filter would.
- First come the guides tagged for that audience that match the rest of the search ("students vpn" → "vpn"), with the usual word beginnings and synonyms; then the guides for everyone that match the rest, then those that match only the whole search, such as a guide for everyone that mentions students. Each part keeps the usual order, a guide is listed once, and the guides for everyone only fill what the limit (8 in the dialog, 50 on the page) leaves.
- A search that is only the audience, such as "student", "for students" or "staff only", lists every published guide tagged for it in title order, then the guides for everyone that match the word itself (and its synonyms), not every guide for everyone.
- The results page says so above the results ("Showing guides for students first, then guides for everyone, because your search mentions students."), in a polite status message that is also read after the result count when it takes focus, with **Search all audiences**, which opens the same search with `?audience=all`. That searches every audience and picks none; the form's **All** still leaves the audience out of the address, so the next search from the form may pick one again. The dialog has a short line, announced with the result count, and the same **Search all audiences** link (44 pixels tall on phones).
- A chosen filter always wins: `?audience=students`, `?audience=faculty-staff` and `?audience=all` search the words as typed. The address without `?audience=`, or with a value search doesn't know, picks from the words, as do the dialog and **See all results**.
- Audience words are found before synonyms are looked up, so the first tier's synonyms are those of the rest of the search. A synonym group that contains an audience word, such as `student, learner`, doesn't make its other terms audience words: "learner" searches as usual, and, like any group's term, brings in "student" when its own results are short. For "student", the group's other terms are still searched among the guides for everyone, as the word is.
- The searches run at the same time and each is limited: the same queries as an ordinary search for each part (whole-word, word-beginning, synonyms only when results are short), plus one for a bare audience word, with no new index. Results are not cached, as before.

**Search insights** lists searches that found nothing. Each row has **Find a guide to add it as a keyword**, which opens the **Articles** dashboard searched for the term, to find the guide that answers it and add the term to its search keywords. Rows whose search can be a synonym term (up to 40 characters, with a letter or number) also have **Add as synonym**, which opens a new group with that term filled in and lists the existing groups it could join instead (**Edit** opens with the term added to the end, to save). A link to a new group with a term that can't be one opens an empty form that says so. A search counts as finding nothing only when the plain search, with no filter and no audience picked from its words, finds nothing, and, for a search that picks an audience, that search finds nothing too: a bare "student" that lists the guides tagged for students isn't recorded, even when no guide says "student".

### Getting started pages

`/getting-started` lists guides for people's first days, one card per group, in the order editors and administrators set: "Guides for your first days at the University, by group." It isn't in the site header: the footer links to it, and so does a small **New here? Getting started** link under the intro at the top of **Topics** (`/topics` only, not a topic's own page), so the header keeps to the ways of finding any guide (**Topics**, **All guides**, **Help Desk**). The home page is unchanged. The pages use the full width of the page: the group cards run three to a row on wide screens, and on a group's page the guides and the **Contact the Help Desk** panel span the page while the intro keeps a readable measure. From 56rem wide the guides are cards, two to a row in order, so their summaries stay short enough to read; narrower, they're one numbered list. Each group is one of:

- **A link to another site:** the card opens a page that already exists elsewhere. Its title is the link, with the same arrow as the **Help Desk** link, and the card names the site it goes to. Migration `023` adds one, published: **Students**, linking to the student getting started page at `https://studentsupport.newhaven.edu/newstudent/`. It is added only when the table is created, so deleting it is permanent.
- **A page on this site,** at `/getting-started/<slug>`: the group's title, its intro (plain text; a blank line starts a new paragraph), **Start with these guides**, a numbered list of the guides chosen for it with their summaries, then the **Contact the Help Desk** panel. Its card shows the intro's first paragraph and how many guides it lists.

Only published groups are shown. A page lists only its published guides: a chosen guide that is a draft, unpublished or in the trash stays chosen but isn't listed until it is published again, a renamed guide stays listed under its new URL, and one deleted permanently is removed. A page with none of its guides published is left off the index and the sitemap, and its own address says nothing is listed at the moment, so a saved link still works. The pages render at request time from cached queries tagged `getting-started` and `articles`, so saving a group, and publishing, unpublishing, renaming or trashing a guide, refreshes them at once.

Editors and administrators manage the groups on **Admin → Getting started** (`/admin/getting-started`); student workers don't see it, and its pages and actions refuse them. The list shows each group's type, what it lists, and whether readers see it (with why not, such as a published page whose guides are all unpublished). **Move up** and **Move down** reorder the groups at once, keeping focus on the moved group. **New group** asks for a title, a URL slug (set once, so links keep working), the type, an intro, and either the full `https://` address of a link or up to 30 guides for a page, picked and ordered like an article's related guides; drafts can be chosen and are listed once published. A page needs at least one guide to be published. Saving a page as a link removes its guides. While no group has a page of its own, the list suggests adding one for faculty and staff, which opens the form titled **Faculty and staff**; its intro and guides are for an editor to write and choose. Up to 50 groups. Only administrators can delete a group; editors unpublish one instead. Creating, changing, moving and deleting groups is recorded on **Activity**. A deleted group's row shows whether it was published, its type, URL slug, link or guides (by URL slug, which the guide picker also searches) and its whole intro with its line breaks, so an administrator can make it again by hand; as everywhere in the log, email addresses in the intro are shown as `[email]`. Groups aren't part of content export and import, like search synonyms and service alerts.

### Service alerts

Administrators can open **Admin → Service alerts** to post a banner that shows at the top of every page, such as a planned outage or a service that is down. Editors and student workers don't see this section, and its pages and actions refuse them.

Each alert has a severity (**Outage**, **Warning** or **Notice**), a plain-text message of up to 300 characters, an optional link that must start with `https://` with optional link text ("More information" by default), and start and end times. Times are entered and shown in Eastern Time (`SITE_TIME_ZONE` in `lib/date-format.ts`); an empty start means now, and the end must be after the start, in the future, and within 366 days. The list groups alerts as **Showing now**, **Scheduled** and **Ended recently** (the last 20). **End now** takes an active alert down at once by moving its end time to now; **Delete** removes an alert entirely. A scheduled alert can be edited or deleted but not ended. Editing an alert without changing a time shown in the form keeps that time exactly as saved, so the audit log records only what changed.

The banner shows alerts whose start has passed and whose end hasn't, at most three, outages first. Messages are shown as text, never HTML. An outage uses `role="alert"`, so screen readers announce it; warnings and notices use `role="status"`, which waits for a pause. There is no dismiss button: an alert stays until it ends. The banner also shows on the admin pages, so administrators see what visitors see.

The banner is rendered per request inside `<Suspense>` from a cached list of alerts that haven't ended, so the build needs no database. Saving, ending or deleting an alert updates the cache at once; the list also refreshes within about a minute if the table is changed outside the app. Whether an alert is showing is decided at each request, so scheduled alerts appear and expire on time. If the alerts can't be read, the cached read returns the last list it read successfully in this app process, so a banner about the outage itself keeps showing on new page loads, and alerts in that list still appear and end on time. Only if the process hasn't read the alerts since it started do pages show no banner and `GET /api/site-alerts` answer 503. Either way the cached read catches the error itself and keeps that result for 5 seconds, so during a database outage pages don't each ask the database again, and Next.js doesn't print an error and stack trace for every page; the first read that succeeds after the outage replaces the remembered list. It logs the real error as `Service alerts could not be loaded.`, at most once a minute per app process, with a count of the repeats it skipped.

The banner sits in the root layout, which stays in place during client-side navigation, so the browser keeps it current itself (`components/LiveSiteAlerts.tsx`): it starts from the alerts in the page and asks `GET /api/site-alerts` again after moving to another page, after a change to the query string alone (such as a new search), or when the tab becomes visible again, at most once every 30 seconds. A check asked for sooner than that isn't dropped: one check runs when the 30 seconds are up. A new page load shows a new, ended or deleted alert at once; a page that is already open shows the change at its next check, so at most 30 seconds after the visitor next moves on, searches or comes back to the tab. A page left open with nothing happening doesn't check, so it keeps showing what it had until then. A failed check keeps the alerts already shown, and an entry in the response that isn't a valid alert is left out while the others show. The server render and the route both leave out a link that isn't a valid `https://` address, with its text, so they always agree. The route returns only the alerts showing now, with the fields the banner displays (`id`, `severity`, `message`, `linkUrl`, `linkText`), at most three and in banner order, never scheduled or ended alerts, times or authors. Its responses are sent with `Cache-Control: no-store` and the same security headers as every route; `proxy.ts` doesn't run for it, and the Nginx Proxy Manager rate limits leave GET requests outside sign-in and search alone.

### Trash

Deleting an article moves it to the trash instead of removing it. Only administrators can do this, from **Move to trash** in the article editor or in a row's **More actions** menu in the article list. The article is unpublished at once: its page, its old URLs, search, the article and topic lists and their counts, and reader feedback all treat it as gone, as for any unpublished article, and the images only it uses are no longer public. Everything else is kept: its revision history, working draft, old-URL redirects, topics, review settings, reader feedback and view counts, and uploaded images. A trashed article isn't published, so it gets no new views.

Administrators can open **Admin → Trash** to see trashed articles: title, URL slug, who moved each to the trash and when (Eastern Time), whether it was published, and how many days are left before it is deleted permanently. Editors and student workers don't see it, and the page and its actions refuse them.

- **Restore** brings the article back as a draft, unpublished even if it was published before, so an editor or administrator can check it and publish it again. Its redirects, topics and history come back with it. If its primary topic no longer exists, restoring is refused with a message saying which topic to create; deleting a topic is refused while articles in the trash still use it, so this only happens if the topic was removed outside the app.
- **Delete permanently** asks for confirmation, then deletes the article with its history, working draft, redirects, topic assignments, and feedback and view counts. Its uploaded images are removed by the usual cleanup of unused uploads. This can't be undone.

Articles are deleted permanently 30 days after they were moved to the trash (`TRASH_RETENTION_DAYS` in `lib/trash.ts`). This happens when an administrator opens **Trash** or moves an article there, at most 100 articles at a time, never on public pages; each is recorded in the audit log as deleted by **System**. Until then a trashed article is treated as gone everywhere in the admin area: it isn't in the article list, counts, the users pages or the feedback report, its editor page shows a notice with a link to **Trash** instead of the form, and every save, publish, revision restore and review is refused with "This article is in the trash." Its URL slug and old URLs stay reserved, so creating an article or changing a slug to one of them is refused with a message that names the trash, and so is an import that matches a trashed article's slug, in either import mode. Exports leave trashed articles out.

### Audit log

Administrators can open **Admin → Activity** to see who changed what in the admin area, newest first, 50 events a page. Editors and student workers don't see it: the page and the function that reads the log send them back to the dashboard. In the article editor, administrators also get **Activity for this article**.

What is recorded:

- **Articles:** created, duplicated (with the original's title and URL slug, and whether its working draft, published version or saved draft was copied), draft saved, published, unpublished, working draft discarded, revision restored (and which revision), URL slug changed (old and new), topics changed (old and new, primary topic first), review owner or review date changed, marked reviewed, moved to the trash, restored from the trash, and deleted permanently, with the slug, title, topics, whether it had been published, and who moved it to the trash and when (never the body). Automatic deletion after 30 days in the trash is recorded as **System**.
- **Topics:** created, changed (including the sort order), deleted, with every field the deleted topic had, so it can be recreated by hand.
- **Service alerts:** posted, changed, ended, deleted, with what a deleted alert showed.
- **Getting started groups:** created, changed (title, intro, type, link, guides by title, and whether it's published; an intro change is named, not copied), moved, with its old and new position, and deleted, with everything the group had, shown on its row: whether it was published, its type, URL slug, link or guides by URL slug, and its whole intro (email addresses masked).
- **Import and export:** an applied import with its counts and up to 25 of the article and topic slugs it changed; an export with its scope and counts.
- **Image uploads:** the image ID, type, stored size, the size it was uploaded at, and its width and height. Removal of unused uploads is recorded as **System**.
- **Accounts:** an account's first sign-in, and a role change made in Entra when it takes effect at sign-in.

Each event keeps when it happened, who did it, with their name and role at the time, and the title of what changed at the time. Changes list the names of the fields that changed, with old and new values only for short fields: title, URL slug, topics, review owner's name, review date, and alert severity and times. A body change is recorded as "content", with the revision number; the summary is named but not copied. Events never hold article bodies, email addresses, IP addresses, tokens or secrets, or image contents and file names. If Microsoft Entra sends no name for a person, so that the admin area shows their email address instead, the log records them as "Unnamed account"; the event still belongs to their account, so the person filter finds it. If the person's account is removed later, their name and role stay and the event shows "(account removed)".

Not recorded: page views, searches, import previews, refused or failed attempts (including forms with errors), sign-ins and sign-outs other than the two account events above, reader feedback, and the app's own removal of expired sessions, feedback counts and audit events.

An event is written in the same database transaction as its change, so a change is never saved without its event: if the event can't be written, the action fails with its usual error and nothing changes. Repeated draft saves are merged: a save by the same person on the same article within 30 minutes of their previous save, with nothing else recorded for the article in between, updates that event, which then shows "(4 saves)" and the time of the last save. One event covers at most an hour from its first save; the next save starts a new event. An import that changed the article since the last save, or that changed more than 25 articles or more than 25 topics and so couldn't list them all, also starts a new event.

Filter by person (or **System**), action, article URL slug and date range. Times are entered and shown in Eastern Time, like service alerts. A merged draft save matches a date range when any time from its first save to its last falls in it. An article URL slug that can't be valid, such as one with a `/`, is ignored with a notice, and all activity is shown. The article filter follows the article back through its URL slug changes and includes imports that changed it. Links open the article, topic, alert or user when it still exists; an old event of a renamed article links to its current URL, and an article in the trash links to its editor page, which points to **Trash**. An article created by an import, or before the audit log existed, has no creation event, so if it reuses the slug of an article renamed or deleted earlier, the article filter can also show that earlier article's events (each with its own title).

Events are kept for 730 days (`AUDIT_RETENTION_DAYS` in `lib/audit-events.ts`). That is a choice made for this app, not a university records policy; change the constant if the records retention schedule says otherwise. Older events are deleted when an administrator opens **Activity**, never on public pages. The action names are listed in `lib/audit-events.ts`; the database checks only their form, so adding an action needs no migration. The log is a record of what happened through the app, not a tamper-proof one: anyone with access to the database, including the app's own database role, can change or delete its rows.

### Audience labels

**Audience**, in the editor's **Article settings**, says who a guide is written for: **Everyone** (the default), **Students only** or **Faculty and staff only**. It is only a label, not access control: the knowledge base is public, so every guide can still be found and read by anyone, and the editor says so. New articles and templates start as **Everyone**.

- **Label:** a guide for students or for faculty and staff shows a small "For students" or "For faculty and staff" label (`components/AudienceBadge.tsx`) under its title on its page, in print too, and next to its title on **All guides**, topic and subtopic pages, search results, the search dialog, **Related guides** and **Getting started** pages. Screen readers hear it after the title, such as "Reset your password, For students". The label is heading-coloured text and an icon on the highlight fill, which passes 4.5:1 in both themes. The home page and the topic sidebar leave it out, so they stay as they are and uncluttered, and so do the admin guide pickers. A guide for everyone has no label.
- **Filter:** **Search** and **All guides** have an **Audience** filter, a plain select with **All** (the default), **Students** and **Faculty and staff**. **Students** shows the guides for students and the guides for everyone; **Faculty and staff** shows the guides for faculty and staff and the guides for everyone, so a guide for everyone is never hidden. The filter is part of the address, `?audience=students` or `?audience=faculty-staff` (on **Search**, also `?audience=all`, from **Search all audiences**, which searches every audience without picking one from the words; see "Audience words" above), and needs no script of its own: on **All guides** it is a plain GET form with **Show guides**, and on **Search** it is sent with the query. (The lists themselves are rendered at request time and streamed, like the rest of the site's pages, which shows them only with JavaScript on.) Each page says what it shows, with a link back to all audiences. **All guides** filters the cached list of guides in memory, so it adds no query; search adds the filter to its query. Search insights record a search that finds nothing at all, not one that only the filter emptied.
- **Help Desk panel:** after a guide for students, **Contact the Help Desk** lists **Student Technical Support** first; after a guide for faculty and staff, the **Help Desk** first. Other pages keep the usual order (`supportContactsFor` in `lib/site-links.ts`).
- **Drafts and history:** the audience goes through drafts like the rest of the article: a live article's audience changes when its working draft is published. The publication review shows a change, such as "Audience: Everyone → Students", revision history shows each revision's, restoring a revision brings it back, **Submit for review** carries it, **Duplicate** copies it, and content export and import carry it as `audience`. **Activity** records changes to it.
- **Articles dashboard:** a guide's audience shows under its title when it isn't everyone, and the **Audience** filter lists the guides with exactly that audience (not the guides for everyone too, unlike the public filter), so editors can check which guides are labelled.
- **Storage:** an `audience` column on `articles`, `article_working_drafts` and `article_revisions` (migration `024`), `everyone`, `students` or `faculty_staff`, `everyone` by default and for every article that existed before.

### Bulk import and export

Administrators can open **Admin → Import / Export**. Editors and student workers don't see this section, and its page and the import and export route refuse them. Export the entire knowledge base, topics only, or the articles in a selected topic and its subtopics. Import the exported JSON on another stack, or use an export as a template.

Exports include topics, articles (published and unpublished, but not those in the trash), their rich text, topic assignments, search keywords (`keywords`, an array of strings), the audience (`audience`: `everyone`, `students` or `faculty_staff`) and related guides (`relatedSlugs`, the chosen guides' URL slugs in order, including any in the trash, so importing an export back into the site it came from keeps them), the uploaded images they use, and the old-URL redirects of exported articles. They do not include working drafts of published articles, revision history, review owners, review due dates or last-reviewed dates, because accounts differ between stacks, nor student workers' review requests, which are workflow state. Publish or discard working drafts before exporting if you want those edits to move. An export fails if an article uses an uploaded image that no longer exists, and the error names the articles to fix.

Choose a file and preview it before applying. The default skips matching slugs. **Update existing content** replaces matching topics and articles, including their publication status and topic assignments. Topics and articles that already match the file are skipped, so their **Updated** date, revision history and audit log stay as they are; the preview counts them as skipped. In either mode, a new article gets the import time as its **Updated** date, because exports don’t carry dates. Records absent from the file stay in place. New article authors are recorded as the importing user. Imports keep the authors of existing articles.

Import matches articles by slug. If the file says an article was renamed (it has a redirect from a slug that is still an article on this stack), the preview reports it instead of creating a duplicate: rename that article to its new slug here, or delete it and then delete it permanently from **Trash**, then import again. An article in the trash is never overwritten or restored by an import: a file with an article whose slug, or old URL, belongs to an article in the trash is refused, in either mode, until that article is restored or deleted permanently. In **Update existing content** mode an existing redirect is moved to the article the file names; in the default mode it is left as it is. Import applies the same checks as saving, so files with images that have no alt text, or that point at other addresses on the importing site, are rejected until they are fixed.

A JSON file may contain just topics or just articles. Use an empty array for the other group. An article's `keywords` are optional and checked as the editor checks them; an article without them, such as one from a file exported before they existed, is imported with none, which in **Update existing content** mode clears any it had here. An article's `relatedSlugs` are optional too: up to 5 different article slugs, never the article's own. Each is matched to an article in the file or already here, directly or by an old URL that redirects to it; one that matches neither, such as a guide left out of a single-topic export, is left out rather than refusing the file. An article without `relatedSlugs` is imported with none, which in **Update existing content** mode clears any it had here. An article's `audience` is optional; one without it, such as from a file exported before it existed, is imported for everyone, which in **Update existing content** mode sets an article here back to everyone. Any other value refuses the file. Search synonym groups aren't exported. The `images` and `redirects` arrays are optional; each redirect is `{ "oldSlug": "...", "articleSlug": "..." }` and must lead to an article in the same file. Article topic slugs must exist on the destination or be included in the file. For older content, replace `#`, `?`, or `%` in slugs and their references before importing.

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

In Microsoft Entra, create a single-tenant app registration. Add a **Web** redirect URI ending in `/api/admin/auth/callback` and create the three app roles above with **Users/Groups** as the allowed member type. Assign users or groups to those roles in the associated enterprise application. For separate dev and prod stacks, register their exact redirect URIs and use the matching origin in each stack. [Microsoft Entra app role setup](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps)

Set `ADMIN_ORIGIN`, `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, and `ENTRA_CLIENT_SECRET` (see [Environment variables](#environment-variables)) in the stack's environment file, or in `.env.local` for local development with `ADMIN_ORIGIN=http://localhost:3000`. Compose passes them to the app at runtime.

For example, the redirect URI for `https://kb.newhaven.edu` is `https://kb.newhaven.edu/api/admin/auth/callback`. Forward the public host and protocol through your reverse proxy so browser requests and server actions use the same origin.

If the reverse proxy enforces an upload limit, allow at least 6 MiB for requests to `/api/admin/article-images` to accommodate image uploads and multipart headers.

The app does not rate-limit requests. Set per-client limits in the reverse proxy for `/api/admin/auth/login`, `/api/search` and `/search`, `/api/article-views`, and server actions as described in [Rate limits](#rate-limits). Server actions such as the search form post to whichever page is open, so a limit on one path does not cover them.

Admin sign-in keeps its in-progress state in an encrypted cookie, so sign-in requests store nothing on the server. The admin tables' column choices and widths are kept in a small cookie per browser, which holds no personal data (see [Articles table: row actions, columns and widths](#articles-table-row-actions-columns-and-widths)). Changing `ENTRA_CLIENT_SECRET` cancels sign-ins that are in progress; users only need to sign in again.

Search insights count each client once per term per day, and each client can add at most 10 terms a day. The client is the last `X-Forwarded-For` address, which the reverse proxy appends. Keep the app reachable only through the reverse proxy, since a client that reaches it directly can set that header itself. That includes every container on the shared `proxy` Docker network (see [Docker](#docker)). Compose publishes `APP_PORT` on `127.0.0.1` for this reason; if you change `APP_BIND`, firewall the port as described in [Nginx Proxy Manager](#nginx-proxy-manager). With Nginx Proxy Manager, also add the `set_real_ip_from` line from [Rate limits](#rate-limits), or a client on a private network can choose the address the proxy appends. Search terms can include personal names, and are kept for 30 days.

Reader feedback stores only counts per article per day (`article_feedback_daily`): how many visitors answered yes and no, how many chose each reason, and how many different client addresses answered (`distinct_clients`). It stores no addresses, client hashes, accounts or free text. The per-address cap and the reader count use the same client address and keyed hash as search insights (`lib/client-hash.ts`), but keep those hashes and their counts only in the app's memory for the current UTC day; a restart forgets them, which at most lets an address send more answers that day and be counted as one more reader. The once-a-day check for each browser lives only in that browser's `localStorage`. Counts older than 400 days are deleted when feedback is recorded or the dashboard is opened. Moving an article to the trash keeps its counts, deleting it permanently deletes them, and renaming it keeps them.

Article views store only a count per article per Connecticut day (`article_view_daily`), never an address, client hash, cookie, user agent, account or time. The per-address caps keep keyed hashes in the app's memory only, as for reader feedback. Signed-in staff, browsers with Global Privacy Control on and likely bots aren't counted, and counts older than 400 days are deleted. See [Article views](#article-views).

Apply new migrations to an existing database before starting a new version of the app. `db/schema.sql` is the full schema for new databases, and `db/migrations` holds only the schema changes made after it, so an existing database needs only those, and the loops below do nothing when there are none. Migrations run in name order and can be run again safely. To change the schema, follow [db/migrations/README.md](db/migrations/README.md).

```bash
(
  set -e
  for migration in $(find db/migrations -maxdepth 1 -name '*.sql' | LC_ALL=C sort); do
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  done
)
```

For an existing Compose deployment, rebuild the database image, run the migrations from the repository on its existing volume, and then rebuild and restart the app. Use the environment file and project name of the running stack.

```bash
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait unewhaven-kb-db
(
  set -e
  for migration in $(find db/migrations -maxdepth 1 -name '*.sql' | LC_ALL=C sort); do
    docker compose --env-file .env.dev -p unewhaven-kb-dev exec -T unewhaven-kb-db \
      sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$migration"
  done
)
docker compose --env-file .env.dev -p unewhaven-kb-dev up -d --build --wait
```

GitHub Actions runs lint, the type check and the tests, builds the app without a database, and checks its public routes, redirects, and health check against a fresh PostgreSQL database. It checks that the build inlined the version, build number and commit into the server code only, and that no public page shows them. It also builds both Docker images, starts the Compose stack, and checks the same in the app image, which must contain neither git nor `.git`. These checks run on pushes and pull requests to `dev` and `main`. The separate **Release** workflow publishes releases from `main` once these checks pass; see [Releasing a version](#releasing-a-version). Workflow actions are pinned to full commit SHAs, with the version in a comment, and Dependabot updates them.
