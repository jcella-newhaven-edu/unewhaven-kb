# Changelog

All notable changes to the knowledge base are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). See "Version and build number" in the README for how to release a version.

## [Unreleased]

### Fixed

- **A person without access who signs in on a computer where someone else is still signed in sees the access-denied message.** Before, the earlier person's session stayed, so the admin area opened under their name and no message showed. Now that session ends, as it does when someone with access signs in there.
- **A user's details page has the same Back to users link as other details pages.** It was always underlined, like a text action; now it's underlined on hover, like **Back to articles** and the rest.
- **A failing health check logs once a minute, not on every call.** /api/health is public, so while PostgreSQL was down every check, from Compose, a monitor or anyone else, wrote a full error to the log. It now logs like the site's other public failures: one line a minute, with how many were skipped.
- **A sign-in callback with no matching sign-in logs once a minute, not on every call.** Anyone can open the callback address, so repeated calls each wrote a warning. It now logs like the site's other public failures. A failed sign-in that gets as far as Microsoft, such as one refused because the client secret has expired, is still logged every time.
- **A guide, topic or getting started address with an encoded null character (%00) in it is a real 404.** It showed the not-found page with a 200 status, which search engines can take for a page that exists.
- **A discarded working draft stays in Revision history when you start a new one.** Draft saves by the same editor within 10 minutes are merged into one revision, and a save soon after **Discard working draft** merged into the discarded draft's revision, replacing it, so it could no longer be restored. The same happened to a submission returned with a note when the student worker saved again. Now the next save after a discard or a return starts a new revision.
- **Mark reviewed keeps the Articles list's Audience filter.** After marking an article reviewed, the list came back with its other filters and sort but not **Audience**, and when Audience was the only filter, an editor with reviews due landed on **My reviews** instead of the list they were on.
- **A guide without a summary has the site's description for search engines.** Its page had no description at all, since the empty summary replaced the site's, which pages without a description of their own use, as topic pages already did.
- **An import with many images no longer fails part-way.** Applying an import writes each image's file between database steps, and a file with thousands of images could leave its database session waiting longer than the 60 seconds the database allows, which ended it with **The import could not be completed**. An import now allows 5 minutes, as it already did for each step.
- **Import and export keep your place while they run, and screen readers hear their progress.** **Apply import** disappeared as soon as you pressed it, and **Preview import** and **Export JSON** were disabled while they ran, so keyboard focus fell back to the top of the page. The buttons now stay where they are, showing they're busy, and when an import ends focus moves to **Preview import**. "Applying import…" and "Download started." are now announced, which they weren't always.
- **Image upload errors give the size limit in MiB.** They said "up to 5 MB", while the limit is 5 MiB, as the image panel and the help text say.
- **Service alerts list in start-time order.** On the admin page, **Showing now** and **Scheduled** came out in the order the database stored them, so an edited alert moved to the end and scheduled alerts weren't in the order they start. Both now list by start time, and **Ended recently** the latest first.
- **Topic titles and descriptions can't hold control characters.** A pasted invisible character, such as a bell or escape, was saved in a topic's title or description and shown on its page, in the navigation and in search. The Topics form and imports now refuse them, as they already did for article titles, service alerts and getting started groups. Descriptions can still have line breaks.
- **An address with an odd ?saved= value no longer breaks Service alerts, Search synonyms or Getting started.** ?saved=__proto__ showed the admin error page instead of the list, and ?saved=toString an empty success message. Only the pages' own notices show now.
- **Sign-in messages in the trash and on Topics name the right accounts.** When a session had expired, they asked you to sign in with an "editorial account", though only administrators can use the trash and student workers can't change topics. They now say an administrator account, and an editor or administrator account.
- **Errors in the service alert, topic, synonym and getting started forms look like the rest of the admin's.** They now sit on the same bordered panel as other admin messages, as do errors from **End now**, the service alert, topic, synonym and getting started **Delete** dialogs, and the trash's **Restore** and **Delete permanently**.
- **Without JavaScript, the chosen Audience in Refine results leads to the search you're on.** When a search's words picked an audience, as "student email" picks students, that choice linked to the Students filter, which is a different search: guides for everyone and for students matching any of the words, without students' guides first, so its list and count weren't the ones shown. The same link was there for a moment on a slow phone before the page finished loading. It now links to the page itself.
- **A search miss that can't be recorded is logged.** When Search insights couldn't check or record a search that found nothing, for example after a migration failed, the search went on as it should, but nothing was logged, so the insights could stop without anyone noticing. It's now logged once a minute, without what was searched.
- **The last small buttons are 44px tall on phones and touch screens.** **Retry search** in the search dialog, the image panel's buttons, the link panel's **Apply**, **Remove link** and **Cancel**, and **Restore revision** in Revision history were 32 to 36px, and **Withdraw submission** was 44px only at phone width, not on a wider touch screen.
- **Reader feedback counts answers by the Connecticut day, as article views do.** Answers were counted by the UTC day, so from 7 PM (8 PM in summer) they went under the next day's date, and **Reader feedback**'s answers and views didn't quite cover the same 30 days. A browser's "already answered today" now also ends at midnight in Connecticut. Answers sent on the evening before the update stay under the next day's date.
- **Search insights count searches by the Connecticut day too.** A search that found nothing after 7 PM (8 PM in summer) was counted under the next day, and **Search insights**' **Last submitted** showed that day's date. Searches made on the evening before the update stay under the next day's date.
- **Pages no longer log a browser warning.** The Permissions-Policy header still turned off browsing-topics, a feature current Chrome doesn't recognise, so every page logged "Unrecognized feature: 'browsing-topics'" in the console. The header no longer lists it; the features it does list stay turned off.
- **The page shown when the whole site fails follows the system's dark mode when the browser blocks site data.** After an error in the browser, it reapplied the saved theme, but when it couldn't read what was saved it gave up instead of following the system setting, as every other page does. Both now run the same code.
- **A pasted table stays whole when its cells hold headings, quotes, code or horizontal rules.** The editor split it into two tables around that block, and the second had no header row, so the article couldn't be saved until the table was rebuilt by hand. Those cells now hold paragraphs, as cells with lists already did: headings, quotes and code become text (code keeps its line breaks), and horizontal rules are left out.
- **In a table, the editor's Text style menu offers only Paragraph.** Choosing **Heading 2** or **Heading 3** in a cell did nothing, since cells hold paragraphs only, but the menu didn't say so. Both are now disabled there, as the lists, quote and code block already were.
- **A title pasted with a tab in it is saved with a space instead.** Copying two spreadsheet cells, for example, puts a tab between them, which the editor's **Title** kept and the server refused with "Enter a title between 1 and 160 characters.", even for a short title. The title field now turns tabs and other invisible control characters into spaces, as it does line breaks. Where one still reaches the server, as in an image's alt text, a tab label, an accordion section title or an alert title, the message now says to remove tabs and other special characters instead of giving the length limit.
- **The editor's Review due date takes a four-digit year at most**, as **Mark reviewed**'s date already did. In some browsers its year could take five or six digits, which the server then refused with "Enter a valid review date."
- **Revision history names subtopics with their parent topic**, as the editor and **Review and publish** do, such as "Students / Email". It gave only the subtopic's title, so moving an article between two subtopics with the same title, such as **Email** under **Students** and under **Faculty and staff**, looked like no change. The three now build the names with one topicLabels().
- **The Articles list's Owner and Audience menus mark the current choice.** The menus dropped the mark meant for it, so screen readers didn't hear which choice was current and it wasn't bold; only the button above said it. The current choice is now checked, with a tick, and bold.
- **My reviews counts only the reviews it would list.** With an **Audience** filter on, its count took in your reviews for every audience, while the list it opens kept the filter, as the **Due for review** count beside it does. When the filter hides all your reviews, the list now says so, with **Clear audience filter**, instead of saying none of your articles are due, and **Show all articles** clears the audience too.
- **An editor's Reset column widths and Reset to default leave an administrator's Author width alone.** On a browser an administrator also uses, a width they chose for **Author**, a column editors don't have, kept both buttons available to an editor whose view was already the default, and pressing either cleared that width. They now look only at the columns you see, as choosing a view already did.

### Changed

- Internal: tests now cover Microsoft sign-in and admin sessions: the callback's state, ID token and role checks, the session lookup's expiry, role and tenant checks against PostgreSQL, the sessions a sign-in ends, the sign-out Origin check and the sign-in route's top-level navigation check. An admin page looks up the signed-in session once per page, instead of once per check (four times on the dashboard). The UUID check that sign-in, the Users pages and article owners each wrote out is one isUuid(). Role lists, the sign-in record type and the resolved build info type are no longer exported, since nothing outside their own files uses them. The health check and the proxy's slug lookup share one withTimeout() from lib/postgres.ts. The proxy and the article and getting started pages find a page with the same WHERE conditions, from lib/data/published-lookups.ts, so they can't drift apart.
- Internal: the article actions check an article's locks and version tokens in one place, write the optimistic-lock token SQL and an article's topic list SQL once each, share the revision ID and review date checks with validation.ts, and share the sign-in-unavailable state and the admin page refresh with the other admin actions. Duplicate compares topic lists in any order, a submitted review owner ID is lower-cased so re-sending the current owner in upper case no longer records a false owner change, and the per-article and per-topic cache tags are gone, since the "articles" and "topics" tags they always came with already refreshed everything (along with the extra query each publish, unpublish and move to trash ran for them). Public pages and the admin build guide and topic addresses with guideHref() and topicHref(), and the editor takes whether to show Move to trash instead of a second copy of the working draft token. Tests now cover every article change's stale-token refusal, Mark reviewed's return to the list and date checks, the editorial loaders' signed-out redirect and the Import and export and Users pages' administrator check.
- Internal: content transfer and images share more of their rules. The import's file check and its plan list problems up to one transferIssueLimit, the import matches synonym groups with the same synonymGroupKey as the file check and export, and builds its topic memberships once per apply. The Topics form and imports check topic titles, descriptions and sort orders with lib/admin/topic-validation.ts. The image size limit in MiB is one articleImageMaxMiB, and the import form uses transferMaxMiB. The upload route's rejection messages must cover every ImageRejection and take the megapixel limit from maxInputPixels, maxImageHeight is no longer exported, lockArticleImages no longer re-checks ids articleImageIds already checked, and the export's comment on related guides in the trash says what the code does. Tests now cover the import's problem limit, the shared topic rules and an apply whose image writes outlast the idle limit, and the image files test no longer leaves image rows that broke a later test's export.
- Internal: the admin's sections share more of their checks. Every server action checks the session and role with one actionSession(), and every admin page's data loader with one requireAdminPage(), both in lib/admin/access.ts, in place of eight copies and eleven local gates. Service alerts and Getting started share one https:// link check, one control-character check and, with search synonyms, one group ID check from lib/form-fields.ts; the Topics form's slug field and check share one topicSlugMax; the four entity forms, their four Delete dialogs and the alert and trash buttons show errors with one ActionError; and the three list pages show their ?saved= notices with one SavedNotice. The admin alert list no longer reads the creator's name, with its second join, or the update time, nor the getting started list a group's position or update time, none of which a page showed; SiteAlertFields and UpcomingSiteAlerts are no longer exported, DeleteTopic's unreachable disabled edit-page button is gone, and the info alert and accent callout use the link token for their blue, so they print black like other links. Tests now cover the alert list's order, the ?saved= lookups, the shared checks, both access helpers and the synonym and getting started Delete dialogs' errors, and check that the article and topic dialogs' errors use the bordered panel.
- Internal: search shares more of its helpers. Checking whether a submitted search is a miss asks for one guide instead of 51, so it no longer runs the synonym lookup for nearly every search. The every-audience address comes from audienceChoiceHref(), the search dialog's fallback address from searchPageHref(), the prefix search's escaping from search-highlight's escapeRegex(), and "1 guide" in the results heading and NoResultsInTopic from guideCount(). The results page's unreachable second NoResults, the unused withAudience() and AudienceSelect's className prop, and GuideResults' heading prop and optional fields are gone; search types used only in their own modules are no longer exported; the search dialog types a result from an older server as it may come; and the All guides Audience select's comment no longer mentions search.
- Internal: the admin builds its article editor and topic edit page addresses with adminArticleHref() and adminTopicHref() from lib/admin-links.ts, in place of ten hand-written copies and the feedback report's own editorHref(), and the proxy's redirects use guideHref() and topicHref().
- Internal: review due dates, the Activity page's date filters and the accessibility statement's review date check a YYYY-MM-DD day with one parseCalendarDate(), and review dates, Search insights' days and release dates are shown with one formatCalendarDate(), both in lib/date-format.ts (the changelog parser keeps its own check, since Node runs it without imports). An impossible review date in the Activity log, which can't be saved, would now show as stored instead of rolled into the next month.
- Internal: the three error pages read the error's reference with one errorDigest(), the Topics page and Refine results show their guide counts with one GuideCount, and the Topics page and its tests take guideCount() from lib/browse-links.ts, so guide-groups.ts no longer passes it on.
- Internal: the comments on UNIVERSITY_NAME and SITE_NAME say the header and footer hard-code the name and that an article's structured data, not link previews, names the University as publisher, and the sitemap's comment says each guide is listed with the time it was last updated, not the day.
- Internal: the article editor makes its TipTap editorProps once, so typing in the body no longer has TipTap set the editor's options again on every keystroke, and in browsers without CSS field-sizing (Firefox and older Safari) the title, summary and keywords fields fit their height only when their text changes, not on every render, so typing in the body doesn't force three layouts of the page per keystroke. The editor's schema and buttons and the server's checks take the tab and accordion section counts, their titles' length and the additional topics limit from shared constants in lib/admin/validation.ts (articleTabsMin, articleAccordionSectionsMin, articlePanelsMax, articlePanelTitleMaxLength and articleAdditionalTopicsMax), and a test checks that the editor and the server allow the same number of tabs and sections. The related guides picker's relatedGuideStatus, an alias of guideStatus that only a test used, is gone, and EditorTableView, the Publication card's class names and the guide picker's GuideOption type are no longer exported, since nothing outside their own files uses them.
- Internal: the admin lists do less work and say what they do. The Articles and Trash pages read their column view cookie with readTableViewCookie() and leave parsing it to TableView, instead of parsing it on the server too for nothing. The unused emptyView is gone, and the Articles list, column view and admin menu helpers used only in their own files (articleColumns, ownerOptions, normalizeView, pageLabels and others) are no longer exported, nor are columnName and SortDirection passed on by table-sort.tsx. Comments no longer call Reader feedback's least helpful list complete (it shows the worst 10), quote a submission line the Articles list doesn't show, list Mark reviewed, Duplicate and Move to trash as icon buttons (they're in **More actions**), or say ArticleList shows guides A to Z or by search rank. The admin menu's and the column views' cookies are written and read with one preferenceCookie() and readPreferenceCookie(), in app/admin/preference-cookie.ts, with one PREFERENCE_COOKIE_MAX_AGE. The service alert, synonym and getting started actions read their text fields with one formValue() from lib/form-fields.ts, in place of three copies.
- Internal: the stylesheet no longer defines colours nothing uses: the text-kb-warning utility, the dark theme's warning text colour that only it read (dark mode's soft warning colour comes from HeroUI's --warning) and the darker gold --color-unh-secondary-dark, which the palette's comment gave as an example. The light theme's warning text colour stays, since the soft warning buttons and chips use it. The search fields' clearButtonTouch uses the site's touch: variant instead of writing each class twice, under max-sm: and pointer-coarse:, which together are the same screens.
- Internal: the PostgreSQL tests run in America/New_York, as the unit tests do, so CI (which runs in UTC) also catches database-backed date code that uses local time where it should use UTC. Both test configs take that zone and their path aliases from one vitest.shared.mts, which is how the database tests had missed it. The schema's comment on articles.topic_slug gives the real reason it has no index (topic pages group every published guide in code, and the search Topic filter's scan is cheap at this size), the Dockerfile's comment says its npm version is pinned and bumped by hand, not "the latest", and the migrations README says new files are numbered from 001 to 998. The production runbook says to set `NPM_CONTAINER` before its proxy commands use it, and that a new production database's Students link and synonym groups come from the schema, not the migrations. The build smoke test no longer probes columns that db/schema.sql itself now creates, which showed nothing the init-order check above it doesn't.
- Internal: the admin tooltip tests wait on Vitest's faked clock instead of sleeping, so the slowest of them take tens of milliseconds instead of up to 3 seconds and a busy machine or CI runner no longer pushes them past the time limit, which is now 15 seconds for the component tests. The article editor's tooltip tests use the shared tooltip helpers instead of copies of their own, the admin menu and editor tests share one matchMedia stub, and a test that fakes the clock no longer stops jsdom's animation frames for the tests after it. The image upload route's tests mock a session of the real shape, with typed mocks, and the sign-in-required tests reset the database mocks between cases, so one failure no longer fails every case after it.
- Internal: the README's release steps say that a release candidate such as `1.0.0-rc.1` is allowed, sorts before `1.0.0`, and is tagged and published as a GitHub pre-release, and its changelog heading rules name a semantic version instead of only `x.y.z`. Its list of what Activity records names review submissions and search synonym groups, and the fields whose old and new values are kept include search keywords, related guides, audience and synonym terms. It also says Duplicate copies the audience, Cancel is a link under the Publication card's buttons and `text-article-title` is one of the named type sizes, that the default image directory follows `NODE_ENV` rather than whether the app runs from a checkout, and fixes a run-on sentence in Audience labels.

### Security

- **Search results pages are kept out of search engines.** The results heading quotes what was searched, so a link to /search with any text in ?q= could get that text indexed under the site's address. The page now asks search engines not to index it, while still following its links to guides. robots.txt still lets them fetch it, so they see that.
- **Guides show a link only if it passes the same check as when it was saved.** The page drew links with a looser check of its own, which let through, for example, a link starting with a slash and a tab, which browsers read as a link to another site. Every save and import already refuses such links, so no guide has one; this keeps the page safe even if one got into the database some other way.
- **The development tools' dependencies have no known advisories.** `npm audit` reported three in packages that only ESLint uses: js-yaml (high) and minimatch and @isaacs/nonrecursive-glob-match (moderate). The lockfile now has their fixed versions (js-yaml 4.3.3, minimatch 11.0.31 and nonrecursive-glob-match 1.1.14). None of them is in the app's image, so the site itself wasn't affected.
- **The containers can't gain privileges.** Both run with Docker's `no-new-privileges`, and the app also drops every Linux capability, which it never needed. Before, code that got to run in the app, as the `node` user, could still use the setuid-root programs in its Debian image, such as su and mount. PostgreSQL keeps its default capabilities, which its startup needs to switch to the `postgres` user. Takes effect when the stack is next recreated with `docker compose up`.

## [0.11.3] - 2026-12-31

### Changed

- **The site has one name: University of New Haven Knowledge Base.** That's the name the header shows, as "University of New Haven" over "Knowledge Base", and the one link previews already used. Browser tabs, bookmarks and search results said "IT Knowledge Base" instead, as did the error pages and the accessibility statement; they now use the full name, such as "Topics | University of New Haven Knowledge Base", and the home page's tab is just "University of New Haven Knowledge Base".
- **Public pages call the content guides**, as **All guides**, **Topics** and **Related guides** already did. Search now says "Search guides", "3 guides match “vpn”" and "No guides match", the search dialog's list is **Guides**, the not-found page lists **Recently updated guides**, and the end of each guide asks **Was this guide helpful?**. Screen readers hear a tab set or table with no heading before it as "Guide tabs 1" or "Guide table 1". The accessibility statement uses the same words, with nothing else in it changed. The admin area still says articles, and addresses stay under /articles.
- **"University account" is capitalised on the admin sign-in page**, as it is on the home page.

### Fixed

- **The page shown when the whole site fails uses the site's font.** It's the page that replaces every other when the site's own frame can't load, and it left out the preview font that stands in for Avenir, so its text fell back to the browser's default font, even on a Mac with Avenir. It now has the same fonts as every other page. The font is set up in one place for both, and the font list no longer breaks if a page leaves the preview font out.
- **The admin's last icon buttons without a tooltip now have one**, like the admin's other icon buttons.
  - **Narrower** and **Wider** in **Columns**, which were just a − and a +, name themselves on hover and keyboard focus. As with the others, the tooltip stays showing when Tab scrolls the panel to the button. Screen readers still hear which column, such as "Wider Status column".
  - The × that closes **What's new**, **Draft preview** and the review dialog says **Close**, on hover and keyboard focus. It doesn't show as the dialog opens, since focus starts on the dialog, not the button.
  - The **Articles** search box's × says **Clear search**, and a guide picker's down arrow says **Show guides**, on hover. Neither is in the Tab order: Escape clears the box, and the down arrow key opens the list.

## [0.11.2] - 2026-12-30

### Changed

- **The runbook says production uses its own Nginx Proxy Manager instance**, separate from dev's, instead of saying the production proxy isn't decided. Its proxy step keeps what the proxy must do (HTTPS with HSTS, the forwarded host and protocol, and the rate limits before content is loaded) and now also gives the request sizes imports and image uploads need (32 MiB and 6 MiB) and the read timeout for large imports, which were under Open items. The README and the monitoring guide say the same.

### Fixed

- **An admin icon button's tooltip stays showing when Tab scrolls the page to it.** The page scrolling closed a tooltip, so a keyboard user who tabbed to a button below the fold saw only its icon. Now, once the page stops, the tooltip opens again while the button still has keyboard focus, as the editor's **Add** and **Remove** buttons did from 0.11.1. This covers the admin tables' icon buttons (**Edit**, **More actions**, **Delete topic**, and **Getting started**'s **Move up** and **Move down**), the guide pickers' **Move up**, **Move down** and **Remove**, the formatting toolbar's buttons, which also kept losing their tooltip when the toolbar's row scrolled sideways on a phone, and the collapsed admin menu's icons. Escape, pressing the button, or moving on still closes it, and a tooltip opened by hovering still closes when you scroll.

## [0.11.1] - 2026-12-29

### Added

- **An export of all content includes the search synonym groups and the getting started groups**, so it can restore the site or move it to another stack, and an import adds or updates them. Before, both were left out and had to be made again by hand. Topic exports still leave them out, and files exported before import as they did.
  - A synonym group in the file matches the group here with the same terms, or else the one it shares the most terms with. So a site whose groups share a term, which **Search synonyms** allows, imports back into itself, or onto a new stack that has its own wifi group, without refusing or losing a group. **Skip existing content** leaves a matched group as it is; **Update existing content** replaces its terms with the file's. A file group that can't be told apart from another, because it shares as many terms with two groups here, or shares terms with the same group here as another file group does, isn't guessed at: **Skip existing content** leaves it out and counts it as skipped, and **Update existing content** stops with a preview that says which groups to merge or change. A file without either kind of group doesn't read them, so a change to them between the preview and **Import** doesn't stop it.
  - A site with two synonym groups of the same terms, which **Search synonyms** allows, lists that group once in its export, so the file can still be imported, into the same site too.
  - Getting started groups match by URL slug, like topics. New ones go after the groups already here, in the file's order, and the ones here keep their place. A page's guides are named by article slug, so they're found after the file's articles are imported, or by an old URL; the preview names any guide that's neither in the file nor here.
  - The import preview counts **Synonym groups** and **Getting started groups** beside topics, articles and redirects (and on phones its **New**, **Updated** and **Skipped** headings no longer run together), **Activity** records them in the import's and export's counts, and search and the Getting started pages show an import's changes at once. **Content to export**'s first choice is **All content**, and says what it includes.
  - Saving a synonym group or a getting started group while an import is changing the groups waits for the import, then asks for a reload if the import changed that group. An import that PostgreSQL stops to break a deadlock with another save says the database is busy, so it can be tried again.
- **A guide can't be published with a template's placeholder text still in it.** **Publish article**, **Publish changes** and a student worker's **Submit for review** are refused while the body still has a paragraph that is exactly a template's placeholder, such as "Step one." or "Answer.", or an accordion section still titled "Question one?". The message says what's left and where, such as *Replace the template text before publishing: "Step one.", "Step two.", and "Step three." under "Steps".*, in the review dialog and the Publication card, and marks the body. Saving a draft is still allowed. The server makes the check when the guide is published or submitted, so it covers a saved draft published without changes too.
  - The template headings, such as "Steps", can stay, and the same words inside your own sentence, such as "Step one. Open the app.", don't count.
  - While **Publish** or **Submit for review** is working, focus stays on it, so when the server refuses, for this or any other reason, focus is still in the dialog with the message instead of on the page behind it.
  - An import still publishes such an article, so an export of a site that has one can be imported, but the import preview names the articles, and **Activity** records how many.

### Fixed

- **A breadcrumb that wraps on a phone no longer starts a line with a chevron.** Each chevron now follows its crumb and moves to the next line with it, so a long trail such as Home › Sample Wi-Fi and network › Sample VPN › Connect to the sample VPN breaks between crumbs and every line starts with a crumb's name. A line may end with a chevron, which reads as "the trail continues". A long topic or group name that has to wrap keeps its chevron right after its last word. It's the same on articles, topic pages, **Search**, **Getting started** and the other pages with a breadcrumb.
- **The 7-day views figure on Articles fits on one line.** Under each count in the **Views** column it reads "7 days: 255" instead of "Last 7 days: 255", which broke onto two lines under the count beside the admin menu, and the column is 16 pixels wider by default (a four-digit figure fits too), taken from the narrowest the **Article** column gets, so the table still fits a 1440-pixel window beside the menu. Screen readers still hear "Last 7 days". Column widths you've set yourself are kept; **Reset column widths** gives the new default.
- **A tab group's and an accordion's buttons stay on the same row as the block's name on phones.** At 375 pixels **Tabbed content** left **Add tab** and **Remove** on a second row, 3 pixels short of room, and at 320 pixels the accordion did the same. Below 640 pixels **Add tab** and **Add section** now show just their + as a 44-pixel circle, keeping their name for screen readers and showing it in a tooltip on hover and keyboard focus. On a 320-pixel phone **Tabbed content** takes two lines beside the buttons instead of pushing them down. From 640 pixels the header looks as it did.
  - The body's **Remove** buttons, which are always just a bin, also name themselves in a tooltip, as the admin tables' icon buttons do.
  - When Tab reaches one of these buttons and the page scrolls to show it, its tooltip opens again once the page stops, instead of closing with the scroll and leaving just the icon.

## [0.11.0] - 2026-12-29

### Changed

- **Every button is HeroUI's pill.** Buttons were HeroUI's rounded pills in some places and rounded rectangles in four different sizes and weights in others.
  - The admin's **New article**, **New topic**, **New alert**, **New synonym group** and **New group** (one shared link now) and **Sign in with Microsoft** are HeroUI's primary button, the same as **Save**, instead of a second, rectangular blue button.
  - **Print**, the error and "page not found" pages' buttons, the search page's **Search**, **All guides**' **Show guides**, the home page's **Submit a ticket**, the header's **Search** button, the import and image file pickers' **Choose file** and a revision's **Try again** are pills. The search page's **Search** and the main button on the error and "page not found" pages change colour too: they're HeroUI's primary button, UNH blue in light mode (gold in dark mode), like **Save**, where **Search** was gold and the error pages' button navy.
  - The row buttons in the admin tables (**Edit**, **More actions**, **Delete**, **Restore** and the rest), **My reviews** and **Due for review**, the buttons in **Columns**, **Activity**'s **Filter** and the editor toolbar's menu buttons are pills.
  - **Was this article helpful?** and **Copy link to this page** use HeroUI's buttons, and the reasons after **No** are HeroUI's radio group. After **No**, focus moves to the first reason, read with the question.
  - Outlined buttons, such as **Print**, **Copy link to this page** and **Was this article helpful?**'s, have an edge that stands out at 3:1.
- **Form fields have visible edges.** Text boxes, text areas, search boxes and dropdowns on the admin pages, the search page and in the search dialog have a 1px edge that stands out at 3:1 in both themes, where HeroUI's had almost none, and they are all one height: 40 pixels, 44 on phones and touch screens. The hand-made fields (the **Activity** filters, the import file picker, the copied-link box and the **Audience** select) have the same edge, fill and corners.
- **One type, corner and screen-width scale.** Text uses Tailwind's sizes and its standard font weights (medium, semibold, bold and extrabold), which match Avenir Next's real faces on Macs, so headings and labels look the same weight on a Mac as on Windows. Corners follow HeroUI's scale, and layouts switch at Tailwind's widths and six named ones, each written one way, with the admin menu and the admin tables' column widths reading the same values in their scripts. The home page looks as it did, apart from the header's text below, the pill-shaped **Submit a ticket** button and the service alert's slightly rounder corners.
  - Most 13-pixel labels and hints are now 14 pixels, and 17-pixel intros and card headings 18. Page titles on the browse, admin and error pages share one size. The header's "University of New Haven" line is 11 pixels on phones instead of 10, and "Knowledge Base" 14 instead of 13.
  - Headings' letter spacing, the small gaps in admin list rows and a few widths come from Tailwind's own scale instead of one-off values. The search results' heading and status line are at most 48rem wide instead of 50.6rem, and page intros 42rem instead of 40rem.
- **Status colours come from the theme.** The service alert banner, article callouts and the admin chips use one set of danger, warning and success colours that switch with the theme, instead of separate shades in each place. HeroUI's grey fills (secondary buttons, key hints and plain chips) use the site's blue-grey instead of a second family of greys. Article tables, admin tables and the editor's phone toolbar share one shade at the end of a row that scrolls sideways.
  - In dark mode, **Awaiting review**, an administrator's role, **This build** and an info alert's label are blue instead of gold, so they no longer look like the amber **Review overdue** warning.
- **The current section and the selected tab are shaded and bold**, like the side lists.
  - The header marks the section you're in with a shaded background and bold text instead of an underline, in the desktop header and the phone menu. Hovering underlines only the other links, so a hovered link no longer looks like the current one. Each link keeps room for its bold label, so the links don't shift between sections.
  - Article tabs mark the selected tab with a shaded background and bold text instead of a coloured bar under it. Selecting a tab doesn't nudge the others.
- **Breadcrumbs are the same on every page and at every width.** An article's breadcrumb is HeroUI's, like a topic page's, and ends with the article itself; on phones it shows the whole trail instead of a single link back to the topic, with the same gap above the article's title as a topic page's, and a long article title in its last crumb stops at two lines, since the heading under it shows it whole. A trail that wraps takes its chevron to the next line with the crumb after it, instead of ending a line with one.
- **Topics and Search share one layout.** **Refine results** on **Search** becomes a column beside the results from 790 pixels wide, as **Choose a topic** on **Topics** does, instead of from 1,024. Narrower, the Topics page's topic picker is HeroUI's disclosure, the same as Search's **Filters**; it opens once the page's scripts have loaded. The choices in both, and in an article's **Topics** column, share one style.
- **Guide titles in lists share one style**: related guides, a getting started page's guides, search results and the **Topics** and **All guides** columns. The titles in the **Topics** and **All guides** columns are now bold, like the others.
- **Article text keeps to a comfortable line length.** Paragraphs, lists and quotes are at most 36rem wide, about 77 characters a line where they ran to 94. Tables, code, images, tabs, sections and callouts keep the column's full width.
- **One external-link arrow.** The Help Desk, ticket and GitHub links all show the same small solid arrow. Icons drawn at 14 to 16 pixels, such as the topic icons in side lists and search results and the editor's toolbar icons, use Heroicons' solid drawings made for that size, so their lines no longer thin out.
- **The footer stacks on phones**: the office's name on two lines, then the links in two columns, instead of breaking "Office of Information Technology" and leaving **Administration** on a line of its own.
- **The Articles list on phones starts near the top of the screen.** Below 832 pixels the status tabs stay on one row that scrolls sideways, and **Owner**, **Audience** and **Sort by** are in a **Filters** disclosure that says how many filters are on and what's chosen, as on **Search**. The search box stays in view, and every filter is still in the address.
- **Admin table columns grow with the text size.** The **Articles** and **Trash** column widths are set in rem, so with a larger browser text size the headings no longer overlap their sort arrows. **Views (30 days)** is headed **Views** with "30 days" under it, instead of taking three lines, and the status chips such as **Awaiting review** and **Returned with a note** stay on one line in a slightly wider **Status** column. **Trash**'s **Column widths** sits at the end of the intro instead of on a band of its own over the table.
- **More of the admin uses HeroUI's controls.**
  - **Import / Export**'s three dropdowns are HeroUI's, like the topic and alert forms'. The editor's **Audience** and a getting started group's **Type** are HeroUI radio groups and its **Published** HeroUI's checkbox, each hint read with its choice. The editor's **Additional topics** are HeroUI checkboxes. **Activity**'s text and date boxes are HeroUI's (its **Person** and **Action** stay the browser's own dropdowns, so the filter still works before the page's scripts load).
  - **Columns** on **Articles** and **Trash**: the views are HeroUI toggle buttons, one tab stop with the arrow keys between them; the columns to show are HeroUI checkboxes; and each column's width is a box you can type in, in pixels, with **Narrower** and **Wider** beside it.
  - **Search synonyms** shows each term as a HeroUI chip, and **Getting started** shows each group's status as a chip (green when readers see it, amber when it's published but hidden, grey when it isn't published), like the other admin lists. A link group's **Lists** column shows the site's name instead of its whole address, and the **Actions** column is wide enough for **Delete** to stay on the same line as the other buttons.
  - Saved and other page notices are HeroUI alerts, like the rest of the admin's messages: "Alert posted." and the other saved messages are green, a full list and other limits amber, and "Showing activity for one topic" blue, each with its icon, instead of a plain shaded box.
- **Every admin dialog's title is bold**, in the card headings' size, so titles such as **Review and publish** no longer look lighter than the subheadings inside them.
- **The editor's toolbar stays one row.** **Image**, **Alert**, **Tabs**, **Accordion** and **Table** are in one **Insert** menu, and **Undo** and **Redo** come first, so the toolbar fits on one row on a laptop instead of leaving **Undo** and **Redo** alone on a second row under the site header. In a narrower window the row scrolls sideways, as on phones, so the sticky toolbar never grows to cover more of the article.
- **The editor's body looks like the published article.** Headings, paragraphs, numbered steps, lists, quotes, code and tables use the same styles as the article page, from one shared set, so what an editor sees is what readers get. Table cells keep an edge in the editor so empty ones can be clicked into.
- **The Publication card's buttons line up.** **Save** fills its row, **Review and publish** and **Preview** follow (side by side where both fit), and **Cancel** is a link under them. **Duplicate**, **Unpublish** and **Discard working draft** share their rows evenly, instead of four rows of different-sized buttons with ragged ends.

### Fixed

- **Text that was too faint now passes the contrast minimum.**
  - Form errors: the message under a field, an invalid field's label, "Review the fields marked below" and the editor's save errors are a deeper red, 5.6:1 on white and 6.5:1 in dark mode, where HeroUI's red was 3.5:1 and 4.0:1.
  - **Unpublish**, **Discard working draft** and **Move to trash**, the **Warning** chip on **Service alerts**, the trash countdown chips and HeroUI's grey labels (such as "Select a topic" and the slug's "/articles/" prefix) reach 4.5:1 in light mode. The **Review overdue** chip no longer needs a colour of its own to pass.
  - Placeholders such as "Search articles…" in the search dialog and "Search title, topic or keyword" on **Articles**, and the search dialog's ↑, ↓ and ↵ key hints, reach 4.5:1 in light mode (the placeholders 6.4:1, where they were 3.4:1).
- **Selected items in side lists are bolder on Macs.** On **Topics**, a topic's page, **Refine results** on **Search** and an article's **Topics** list, the other items are medium weight and the selected one bold. Before, Avenir Next drew most of them in the same bold face, so only the pale shading marked the selection.
- **Keyboard focus is always visible.**
  - Links and controls the site styles itself show the same 2-pixel outline in UNH blue (gold in dark mode) as HeroUI's controls, drawn just inside where an outline outside would be cut off, as in the admin menu and the article **Topics** list. Links in an article's text, **On this page** and an article's **Topics** list showed the browser's own ring instead, and HeroUI's accordion and toolbar menus showed two rings at once. The panel under an article's tabs, which Tab reaches when it holds no links, had no outline at all.
  - The home page's search box shows its gold focus outline. It was set up but never drawn, because HeroUI's styles turned the outline off.
  - Focus no longer hides under the editor's toolbar. Moving back through an article with Shift+Tab, a block's controls (an image's alt text, a tab's title, an alert's type and title, **Remove** buttons) could end up wholly behind the sticky toolbar; they now scroll into view below it, and below a link or image panel open under it.
  - An editor's table can take keyboard focus and is named, so it can be scrolled with the arrow keys, as the article's tables can.
- **Touch targets are 44 pixels on phones and touch screens.**
  - Public pages: the footer links, the header's links, logo and dark mode switch, breadcrumbs, **On this page** and **Contact the Help Desk** under it, an article's **Topics** list, article tabs, **Was this article helpful?** and its reasons, **Copy link to this page**, the home page's **All topics**, and the search dialog's **Close** and **See all results**. The search dialog no longer shows its arrow-key hints on touch screens. A guide's title in search results responds to a tap over its whole 44-pixel height, where the topic line above it and the summary under it took a few pixels.
  - Admin pages: the **New …** buttons, the status tabs, **My reviews** and **Due for review**, **Owner**, **Audience**, **Sort by**, **Search** and the search box's clear button, column headings' sort links, the row buttons on touch tablets, each row's title, **Back to …**, **Cancel** and the forms' save buttons, the empty list's links, **Activity**'s **Filter**, **Clear filters**, **Open article**, **Only this article** and page links, and the version line at the end of each admin page. The column resize handles are wider on touch screens.
  - More admin links and fields: the live article's address and **Activity for this article** in the editor, a topic's and a getting started group's address, **Delete topic**, **All releases on GitHub**, the commit, release notes and **Earlier versions** links in **What's new**, the URL slug box with its "/articles/" prefix and a guide picker's list button.
  - Dialogs: the **×** in the corner of **Review and publish**, **What's new** and the draft preview, which stays round, and **Cancel**, **Publish changes**, **Unpublish article**, **Move to trash**, **Duplicate**, **Close** and the other buttons along a dialog's bottom.
  - The editor: the toolbar's buttons and menus, **Remove**, **Add tab** and **Add section** in the body's blocks, the **Additional topics** rows, the Publication card's and the bottom bar's buttons, **Duplicate**, **Unpublish**, **Discard working draft**, **Move to trash** and **Undo review changes**. On phones a tab's or section's title and an image's alt text put the label over the field, so the field and its **Remove** button keep one row, and a tab group's **Add tab** and **Remove** stay together.
- **The review dialog's preview fits on phones and tablets.** In **Review and publish** and **Submit for review**, the article preview was as wide as the article page and cut off at the right edge below about 870 pixels; it now fits the dialog, at 320 pixels too.
- **The editor's toolbar no longer slides 1 pixel under the site header** when the page scrolls, and the side columns on **Topics**, **Search**, an article and the admin menu stop just below the header's line. The header's height now counts its bottom border, and the page frame, the header and the editor's **Save** bar share one side gutter and one stacking order.
- In the editor, an alert's **Alert type** and **Alert title** fields have an edge that stands out at 3:1 on the alert's tint, in both themes, as well as on their own fill.
- **Code blocks show when a line runs off the edge.** The edge is shaded while part of a line is hidden past it, as a table's is, so a long command isn't copied half way.
- **Getting started step numbers show on phones**, beside each guide's title and summary. They were hidden below 530 pixels.
- **The support teams' details line up.** Both teams' phone, email, hours and location start at the same place, where the second team's started further right.
- The Topics page and an article page switch to their side columns at the same width. At exactly 790 pixels, one used its wide layout and the other its narrow one.
- **A topic that can't be deleted says why to everyone.** On **Topics**, the trash button of a topic still in use can now take keyboard focus: hovering or focusing it shows "Can’t delete yet", and pressing or tapping it opens a short note with the reason. Before, the reason showed only in a mouse-hover tip.
- **Skip to content** on an admin page goes past the admin menu to the page itself, instead of leaving a dozen menu links before it.
- An article page no longer has two unnamed side regions in screen readers' landmark lists; its **Topics** and **On this page** navigation keep their names.
- The **Articles** status tab that's showing is no longer announced as a second "current page" beside the admin menu's **Articles** link.
- **Search insights**' first paragraph keeps to the same width as the other admin intros, instead of running the width of the page.

## [0.10.0] - 2026-12-28

### Added

- **Search reads audience words.** A search that names students ("student", "students vpn") or faculty and staff ("faculty email", "staff", "employees") lists the guides tagged for that audience first, then the guides for everyone, in the search dialog and on the results page. Guides only for the other audience are left out, as the **Audience** filter would.
  - The rest of the search is matched as usual, with word beginnings and synonyms, so "students vpn" lists the VPN guides for students, then the VPN guides for everyone, then guides for everyone that mention students.
  - A search that is only the audience, such as "student", lists every published guide for students in title order, then the guides for everyone that match the word, not every guide for everyone.
  - A search of only the audience and words excluded with `-`, such as "student -vpn", is the bare word with those guides left out: it never lists every guide that lacks the excluded word.
  - Only whole words count, outside quoted phrases and not after `-` (with or without a space after it): "staffing", "studentship", "student-worker", `"student loan"` and `vpn - staff` search as typed, and so does a search that names both audiences. The words, possessives and "faculty and staff" included, are listed in `lib/search-audience.ts` and the README.
  - The results page says so above the results ("Showing guides for students first, then guides for everyone, because your search mentions students."), politely to screen readers and after the result count when it takes focus, with **Search all audiences**, which reruns the search for every audience (`?audience=all`) and moves focus to the new result count. The note says only what was listed and left out: no "first" when no guide for the audience matches, "Some matching guides were left out" when guides for the audience match only its word, and nothing when nothing was listed or left out. The search dialog has a short, underlined version, announced with the result count, and the same link.
  - A chosen **Audience** filter always wins, and searches the words as typed.
- **Refine results on the search page.** A column beside the results, from 64rem, narrows them by **Audience** (All, Students, Faculty and staff) and by **Topic** (All topics and each topic with results), each choice with how many results it lists and the current one shaded and bold. The topic is part of the address, `?topic=<slug>`, next to `?q=` and `?audience=`.
  - A topic takes in its subtopics and every guide listed under it; a subtopic's slug narrows to its topic, and one that doesn't exist is every topic. It narrows the search in the database, together with the audience a search's words pick and a chosen **Audience** filter, so a topic still lists up to 50 guides. The filters narrow each other's counts. When a search finds more than 50, the counts are of the first 50, and the column says so.
  - **Audience** is a HeroUI **TagGroup** with single selection. Until the page has loaded its scripts (or without them), the same choices are links to the same addresses, so a search can still be narrowed to Students or Faculty and staff. **Topic** is a list of links, like the Topics page's, since a TagGroup's rows can't be links: they work without scripts and are announced as links. Following a choice moves focus to the new result count, as a search does. The chosen topic's count is always the number of results listed, even when the counts are of the first 50.
  - On phones and tablets the same choices sit in a **Filters** disclosure above the results, which says how many filters are on and which, with 44-pixel rows.
  - A search that only a topic empties says how many articles in other topics match and offers **Search all topics**, without the spelling advice and suggestions for a search that matches nothing. Search insights never count a topic: the form sends none, so a new search starts in every topic.
- **Matching words are marked** in each search result's summary on the results page, as in the search dialog: whole words that are forms of a searched word ("files" marks "file", "updates" marks "Update" and "Updated"), and a typed word at the start of a longer one, in any case, leaving out words excluded with `-` and PostgreSQL's English stop words, which search ignores. They are worked out on plain text and shown as `<mark>` elements, never as HTML.

### Changed

- **Search insights** still record a search that finds nothing for anyone: the plain search, with no filter and no audience picked, must find nothing, and so must the search that picks an audience, so a bare "student" that lists the guides for students isn't recorded.
- **Show all audiences** after a filtered search, and **Search all audiences** when one finds nothing, now link to `?audience=all` when the search names an audience, so the link searches every audience as it says. `?audience=all` is a valid value on **Search**; addresses without it, or with the old values, work as before.
- The results page's **Show all audiences** and **Search all audiences** links are 44 pixels tall on phones, and following one moves focus to the new result count, as a search from the form does, instead of leaving it on the page.
- **The search page looks like the Topics page.** It uses the container's full width, with no box around the results and thin lines between them. Each result shows its topic's icon and name above the title, the title as a larger blue link with its audience label after it, and the summary at a readable line length. The search box is HeroUI's **SearchField**, whose clear button, like the search dialog's, is a 44-pixel target on phones and touch screens. The **Audience** select left the search form for **Refine results**, and a new search from the form keeps a narrowing filter.
- **The search dialog's results match the page.** Each shows its topic's icon and name above the title, instead of the topic at the right, as well as the audience label and the marked words it already had.
- **Audience labels are HeroUI's Chip.** "For students" and "For faculty and staff" by guide titles (on article pages, **All guides**, topic pages, search results and the dialog, **Related guides**, **Getting started** pages and in print) use HeroUI's **Chip** in the site's colours, which replaces the hand-styled label. The wording, the icon, the comma screen readers hear after a title, the sizes, the print outline and the 4.5:1 contrast are unchanged.
- **Recently updated articles**, under a search that finds nothing and on the not-found page, use the same style as the search results.
- **The admin menu can be collapsed** to a rail of icons, from 64rem wide, so the page beside it gets 160 more pixels: **Collapse menu** at the top of the menu, and **Expand menu** in the same place to bring the labels back.
  - In the rail each page's icon is named in a tooltip on hover and keyboard focus and keeps its name for screen readers. Group headings become thin lines. The current page keeps its shaded background. The signed-in name becomes a badge of initials, named in a tooltip, and **Sign out** an icon button with a tooltip.
  - The page takes the room: the **Article** column of the **Articles** and **Trash** tables widens while the other columns keep their widths, and the article editor puts **Article settings** beside the body from a window about 1096 pixels wide instead of about 1256. The header and footer don't move.
  - The choice is kept per browser in a small cookie, `kb-admin-menu`, with no personal data, and read by the server so each admin page opens with the menu as it was left. The width eases unless the system asks for reduced motion.
  - Narrower windows and phones keep the **Menu** button as before, and touch screens keep 44-pixel targets in the rail.

### Fixed

- The search dialog's **Esc** key hint is heading-coloured: HeroUI's muted key text was 4.05:1 on the key's fill in the light theme, under the 4.5:1 that WCAG AA needs.

## [0.9.0] - 2026-12-28

### Added

- **Audience labels** on articles, for a guide written only for students or only for faculty and staff. They are only labels: every guide stays public, and anyone can still find and read it.
  - The article editor's **Article settings** has an **Audience** choice: **Everyone** (the default), **Students only** or **Faculty and staff only**, saying that the guide stays public. New articles, templates and articles imported from older export files are for everyone.
  - A guide for one audience shows a small "For students" or "For faculty and staff" label under its title, which prints too, and next to its title on **All guides**, topic pages, search results, the search dialog, related guides and **Getting started** pages. Screen readers hear it after the title. The home page and the topic sidebar don't show it, to keep them uncluttered. Article pages' structured data names the audience as a schema.org `Audience`.
  - **Search** and **All guides** have an **Audience** filter: **All** (the default), **Students** or **Faculty and staff**. Each shows the guides for that audience and the guides for everyone, so nothing written for everyone is hidden. It is part of the address (`?audience=students` or `?audience=faculty-staff`), is a plain form that needs no script of its own (the lists it filters, like the rest of the site's request-time pages, are streamed and show only with JavaScript on), and says how many guides it shows with a link back to all of them. Search insights still record a search that finds nothing for everyone, not one the filter emptied.
  - The **Contact the Help Desk** panel lists **Student Technical Support** first on a guide for students and the **Help Desk** first on a guide for faculty and staff. Other guides keep the usual order.
  - The audience goes through drafts like the rest of the article: a live article's audience changes when its working draft is published. The publication review ("Audience: Everyone → Students"), revision history, restoring a revision, **Submit for review**, **Duplicate**, and content export and import (as `audience`) all carry it, and **Activity** records changes to it.
  - The **Articles** dashboard notes a guide's audience under its title when it isn't everyone, and has an **Audience** filter that lists the guides with exactly that audience.

### Changed

- **Getting started** is linked from the footer and from a small **New here? Getting started** link under the intro at the top of **Topics**, and no longer from the site header, which keeps to **Topics**, **All guides** and **Help Desk**. The home page is unchanged.
  - The index's cards, up to three to a row, and each group's page use the page's full width, with the intro kept to a readable measure. From 56rem wide a group's guides are cards, two to a row in order, so summaries never run the width of the screen; narrower, they're one numbered list.
- **A grouped admin menu** replaces the admin bar, whose ten links for administrators took two crowded rows. Its links are grouped under **Content** (**Articles**, **Topics**, **Getting started**, **Trash**), **Search** (**Search insights**, **Search synonyms**), **Site** (**Service alerts**) and **Administration** (**Users**, **Activity**, **Import / Export**), with the signed-in name, role and **Sign out** after them.
  - Each role sees only its pages, as before, and a group left empty isn't shown: editors and student workers get the same menu with only **Content**.
  - From 64rem wide it's a column to the left of the page that stays in view while the page scrolls, and the site's frame widens from 76rem to 88rem on admin pages, header and footer included and from the first paint, so tables keep their room. The article editor puts **Article settings** beside the body only when it has the room (from about 1200 pixels wide beside the menu; under the body when narrower), and its **Save** bar spans the page's column.
  - Narrower, it's one **Menu** button above the page that names the current page and opens the grouped list, with 44-pixel rows (also on touch screens of any width). It closes when a link is followed, and Escape closes it and puts focus back on the button.
  - The current page is marked with a shaded background and a bold label. The public site and the home page don't change, and the sign-in page has no menu.
- **Articles table row actions:** each row has an **Edit** link and a **More actions** menu, named for the article, instead of four icon buttons. The menu holds **Mark reviewed** (editors and administrators), **Duplicate**, **View live page** (published articles, new) and, set apart and in red, **Move to trash** (administrators). Each opens the same dialog as before, and focus goes back to **More actions** when it closes, including when **Mark reviewed** closes once the review is recorded. Phone cards keep 44-pixel buttons and menu rows.
- **Custom columns on the Articles table:** **Columns**, in the table's toolbar, hides and shows columns (**Article** always shows), with **Default**, **Publishing** and **Upkeep** views and **Reset to default**. Hiding the sorted column keeps the sort and says so above the table, with a button to show it again, which moves focus to the column's sort link. A view chosen by someone without the **Author** column (editors and student workers) leaves it as it was for whoever uses the browser next.
- **Resizable columns** on the **Articles** and **Trash** tables: drag a heading's left edge, its border with the column before, or tab to it and use the arrow keys, Home and End, with Enter or a double-click to go back to the default width. The edge stays under the pointer while dragging. **Columns** (on **Trash**, **Column widths**) also has **Narrower** and **Wider** buttons and **Reset column widths**. Columns have minimum widths, the **Article** column takes the space left, and a table too wide for the page now scrolls sideways inside its card instead of squeezing its columns, as it did beside the admin menu in a 1024-pixel window, with **Actions** kept in view at the right edge.
  - The choice is kept per browser in a small cookie, `kb-admin-articles-view` or `kb-admin-trash-view`, for `/admin` only, which holds no personal data. The server reads it, so the table appears with the chosen columns and widths at once. Phone cards don't change.
- `deploy/RUNBOOK.md` says what migration `024` does in the routine deploy and what rolling back past it means, and its student worker check looks for the admin menu.
- **Deploying:**
  - Apply database migration `024` before the new app starts, as in the runbook's routine deploy. It adds an `audience` column, `everyone` for every existing article, to articles, working drafts and revisions; it is a fast metadata change that rewrites no table.
  - No new environment variables and no Nginx Proxy Manager changes.

### Fixed

- **Version history** no longer runs off the side of a phone screen when a release's notes hold a long address or code name: the notes wrap within the page.
- The confirm button in **Move to trash**, **Delete permanently** and the other destructive dialogs is a deeper red, so its white label has at least 4.5:1 contrast: it had 3.5:1 in light mode and 4.4:1 in dark.
- The green label of the **Published** and **Live** chips has 5.6:1 contrast in light mode, up from 4.0:1.

## [0.8.0] - 2026-12-27

### Added

- **Student worker role**, from a new Microsoft Entra app role with the value `KB.StudentWorker`, for people whose changes an editor or administrator publishes.
  - Student workers see only the **Articles** dashboard. They can create articles as drafts, edit drafts and working drafts, upload images, preview, restore a revision into the draft, **Duplicate** articles, and discard a working draft that they started and nobody else has saved.
  - They can't publish or unpublish, mark articles reviewed, change review owners or dates, manage topics or **Getting started**, or use the administrator sections. The editor says so where those controls would be.
  - Someone with several roles gets the one with the most access: administrator, then editor, then student worker. Review owners must be editors or administrators, so student workers aren't offered as owners, and their browsers get only the current owner's name, not the list of accounts.
- **Review before publishing** for student workers' changes.
  - A student worker's **Review and publish** is **Submit for review**, which saves the changes and marks them awaiting review. They can withdraw a submission, and saving more changes keeps it awaiting review.
  - The **Articles** dashboard has an **Awaiting review** tab with a count, shown to every role so student workers can follow their submissions, where editors and administrators find the changes to review. Submitted rows have a status chip, and the editor shows "Submitted for review by *name* on *date*".
  - From the review dialog, an editor or administrator can edit and publish the changes, or **Return with note** (required, up to 500 characters), which the student worker sees in the editor until they submit again.
  - There are no email or Teams notifications. Submitting, withdrawing and returning are recorded on **Activity**, which records a note's length but not its text. An import that replaces an article's submitted changes ends its submission, and **Activity** records that too.
- **Review reminders on the dashboard** (no emails or Teams messages):
  - **My reviews**: a toggle with a count that shows the articles you own whose review is due or overdue, combining the **Owner** and **Due for review** filters. Opening `/admin` with no filters selects it for an editor or administrator who owns at least one such article. Student workers, who can't be review owners, don't get it. Selecting it again turns off those two filters and keeps the status tab, search and sort.
  - **My reviews** and **Due for review** show when they're on with a filled background, bold text and a tick, not only a colour change. When a status tab hides all of your reviews, the list says so and offers **Show all statuses**, and **Show all articles** clears every filter.
  - A sortable **Last reviewed** column, on the table and on phone cards. Sorting oldest first puts never-reviewed articles at the top. The editor's **Review schedule** card shows when the article was last reviewed beside the review owner and due date. Administrators also see who marked each article reviewed. Nothing new appears on public pages.
- **Article templates**: a new article's body can start from **Blank**, **How-to**, **Troubleshooting**, **Known issue** or **FAQ**, chosen from **Start from a template** above the body. Each fills the body with headings, numbered steps, a warning alert or an accordion of questions, with generic placeholder text to replace. Choosing another template replaces an untouched body; once the body is edited, the templates are disabled until it is cleared, so typed work is never replaced. A body that is still just a template doesn't count as an unsaved change.
- **Duplicate**, in the article editor and as a row action on the **Articles** dashboard, for every role.
  - It copies the title, summary, topics, body, search keywords and related guides of the working draft if there is one, otherwise of the article itself, and says which, into a new private draft called "*title* (copy)" at `<slug>-copy` (or `-copy-2` and so on), then opens it in the editor.
  - The copy gets its own history and none of the original's review owner, due date, last review, review request, revisions, old URLs or feedback. Uploaded images are shared by ID.
  - If the article changed since the page loaded, Duplicate asks you to reload instead of copying something else. **Activity** records it as **Article duplicated**, with the original's title and URL slug.
- **Search keywords** in the article editor's **Article settings**: other words people search for that the title doesn't use, such as a product name, separated by commas (up to 20, each up to 40 characters).
  - Readers never see them. Search finds the article by them, weighted like the title, and the **Articles** dashboard's search matches them too.
  - They go through drafts like the rest of the article: a live article's keywords change when its working draft is published, and the publication review, revision history, restoring a revision, **Duplicate**, and content export and import all carry them. **Activity** records keyword changes.
- **Search synonyms** (**Admin → Search synonyms**, administrators only): groups of words that mean the same thing to people searching, such as "wifi, wireless".
  - A search with few results that uses a term from a group also finds articles with the group's other terms, after the ones that matched what was typed.
  - Administrators add, edit and delete groups of 2 to 10 terms. Terms match whatever their case, dashes or punctuation around words. Each change applies from the next search and is recorded on **Activity**.
  - **Search insights** rows link to **Find a guide to add it as a keyword**, which opens the **Articles** dashboard searched for the term, and, when the search can be a synonym term (up to 40 characters, with a letter or number), to **Add as synonym**, which opens a new group with the term filled in and lists existing groups it could join. A link with a term that can't be one says so instead of opening an empty form.
- **Related guides** in the article editor's **Article settings**: up to 5 other articles, in the order chosen, listed after the article's body under a **Related guides** heading, before **Was this article helpful?**, with each guide's title and summary.
  - **Add a related guide** searches every article not in the trash by title, drafts included and marked as such, never the article itself. Each chosen guide has **Move up**, **Move down** and **Remove**, with 44px touch targets on phones.
  - Only published guides are listed to readers. The editor says when a chosen guide is a draft or in the trash, and it stays chosen. When none of the chosen guides can be listed, including when none are chosen, the page lists up to 5 other published guides from the article's primary topic, then from anywhere in its top-level topic, most recently updated first. With nothing to list, the section isn't shown.
  - They go through drafts like topics: a live article's list changes when its working draft is published, the publication review and revision history show them, restoring a revision brings them back, and **Duplicate** copies them.
  - A renamed guide stays chosen, and one deleted permanently is removed. An editor who had the article open while a chosen guide was renamed can still save: the guide's old URL slug is followed to its new one. A guide renamed before it was ever published leaves no old URL, so then, as when a chosen guide was deleted, the save is refused with a message to remove it and reload.
  - Publishing, unpublishing, renaming or trashing a guide refreshes the pages that list it. **Activity** records changes to them. Content export and import carry them as `relatedSlugs`, including guides in the trash, so importing an export back into the site it came from changes nothing; import leaves out any that name no article on the destination.
- **Anonymous article view counts**, shown only in the admin area. There is no public popular list.
  - Each article page sends one request to `/api/article-views` from the browser after the page is shown (a page opened in a background tab counts once it's shown), and again each time a link leads back to it, but not on **Back** or **Forward**, so pages stay cached and nothing is counted while the server renders them.
  - The database keeps only a count per article per Connecticut day, for 400 days: no IP address, cookie, user agent, account or time of day.
  - Not counted: anyone signed in to the admin area, browsers with Global Privacy Control on, likely bots and scripts by user agent, and requests from other sites' pages. Each network address counts at most 100 views of an article and 1,000 views in all per day, remembered in the app's memory only, which undercounts a busy shared campus address.
  - The **Articles** dashboard has a sortable **Views (30 days)** column, on the table and on phone cards, with the last 7 days under each count, for every admin role, and **Reader feedback** shows each article's views beside its answers. If the counts can't be loaded, the column says so and the list still works.
  - A per-client rate limit for `/api/article-views` in `deploy/nginx-proxy-manager` (10 a second, burst of 50), with view requests left out of the limit on other posts, so readers' page views on a shared campus address can't use up the limit that admin saves need.
- **Getting started** pages for groups of people in their first days, at `/getting-started` ("Guides for your first days at the University, by group."), linked from the site navigation, the phone menu and the footer. The home page is unchanged.
  - The index shows one card per published group, in the order editors set. A group is either a link to a page on another site, whose card has the same arrow as the **Help Desk** link and names the site, or a page here at `/getting-started/<slug>` with its title, a plain-text intro, **Start with these guides** (a numbered list of the guides chosen for it, with their summaries) and the **Contact the Help Desk** panel.
  - Pages list only published guides, so a guide that is unpublished or moved to the trash drops off at once and comes back when it is published again. A page with no published guides leaves the index and the sitemap. The index and each listed group page are in `/sitemap.xml`, and unknown or unpublished group pages return a real `404`.
  - Migration `023` adds one published group, **Students**, linking to the existing student getting started page at `https://studentsupport.newhaven.edu/newstudent/`. There is no Faculty and staff page yet: editors add it.
  - **Admin → Getting started**, for editors and administrators (not student workers): add, edit, publish and unpublish groups, choose a page or a link, write the intro, pick and order up to 30 guides with the same picker as related guides (drafts are listed once published), and reorder groups with **Move up** and **Move down**, which keep focus on the moved group and announce its new place. A page needs a guide before it can be published, and a group's URL slug is set once. While no group has its own page, the list suggests one for faculty and staff.
  - Only administrators can delete a group. Every change is recorded on **Activity**, and a deleted group's row shows what it had, so it can be made again by hand: whether it was published, its type, URL slug, link or guides by URL slug, and its whole intro (email addresses in it are masked, as everywhere in the log). Groups aren't part of content export and import.
- **Print** on every article, beside the **Updated** line: a button named "Print this guide" that opens the browser's print dialog.
  - Printed articles, from the button or the browser's menu, leave out the site header, navigation and footer, service alerts, breadcrumb, topic sidebar, **On this page**, related guides, the feedback question and the buttons. Every tab panel prints one after another under its label and every accordion section prints open, even when the page's scripts haven't finished loading or one failed to load.
  - Text is black on white with no backgrounds in either theme. A web link's address prints after its text unless the text already is the address. Tables and code wrap instead of scrolling, and steps, table rows, tables, callouts, code and images aren't split across pages where they fit.
  - The page ends with the guide's address on `https://kb.newhaven.edu` and its **Updated** date. The **Contact the Help Desk** panel stays, tighter and without the copy button, so the phone numbers and email addresses are on the page.
- **Link previews**: a link to a public page pasted into Teams, Slack, LinkedIn, Facebook, X or Mastodon shows a card with the page's title, description and a share image.
  - Every public page names the site as "University of New Haven Knowledge Base", as the header does, with locale `en_US` and a large-image Twitter card. The share image, at `/opengraph-image`, is a 1200 × 630 PNG built once at build time with no database: the header's book icon, the site's name, its description and `kb.newhaven.edu` on the home page hero's navy, in Geist, with no logo.
  - Articles preview as articles with their summary, **Updated** time and, when recorded, when they were first published. Topics, subtopics, **Getting started** and each group page preview with their own title, description and address. Articles, topics, the home page and the Getting started pages also name their canonical address on `https://kb.newhaven.edu`.
  - Googlebot, Bingbot, Mastodon and the preview services on Next.js's list get these tags in the page's `<head>`, where Google requires the canonical link and simple previewers look. Browsers and other agents get them later in the page, so their pages still start from the prerendered shell. Admin pages have no preview tags and stay `noindex`.
- **Structured data for search engines** on every article page: a schema.org breadcrumb (Home, the topic, the subtopic if any, then the article) and a `TechArticle` with the title, summary, address, dates and the University as publisher, in one `<script type="application/ld+json">`. Its JSON escapes `<`, `>` and `&`, so a title can't end the element, and browsers never run it, so it needs no change to the Content-Security-Policy now or if a nonce-based `script-src` is added later.

### Changed

- The two search synonym groups that were built into the app (Wi-Fi, and multi-factor authentication) are now rows in the database, added by migration `020` with the same words, so administrators can change or delete them. Every word that used to bring in a group still does. Two things differ: any term of a group now brings it in, so searches with the phrases "wi fi", "multi factor authentication" or "two factor authentication" now also find the group's other terms, and "twofactor", which used to only bring in the multi-factor group, is now searched for with the group's other terms.
- Unselected article tab panels are now in the page, inert and hidden, instead of left out until their tab is chosen, so printing can show them. On screen they still can't be seen, focused or read by screen readers.
- The admin bar's links now wrap beside the account name and **Sign out** on wider screens, so an administrator's ten sections take two rows at 1440 pixels wide with the account on the right, instead of three rows with **Trash** alone and the account under it. Phones keep the single scrolling row.
- `deploy/RUNBOOK.md` says what each of migrations `019` to `023` does in the routine deploy and what rolling back past each means, including deleting student workers' sessions when rolling back past `019` and the clean-up after rolling forward again. Its dev-to-production steps and backup note list what content exports leave out: **Getting started** groups, search synonym groups, service alerts, review requests, and view and feedback counts, which are recreated by hand on production.
- **Deploying:**
  - Apply database migrations `019`, `020`, `021`, `022` and `023` before the new app starts, as in the runbook's routine deploy. Migration `019` adds the student worker role to the role checks, the review requests table and a column on working drafts. Migration `020` rewrites the articles table once to add keywords to the search index (under a second for 2,000 articles in a test) and adds the synonym groups table. Migration `021` adds the related guides table and columns without rewriting any table. Migration `022` adds the `article_view_daily` table. Migration `023` adds the getting started tables with the **Students** link, and lets the audit log record changes to them.
  - On each Nginx Proxy Manager instance, update the `kb_` zones in `http_top.conf` (the new `kb_views` zone and the changed `kb_write_client` map), reload, then paste the new `advanced.conf`, in that order, as the README's "Rate limits" describes.
  - Add the **Student worker** app role to each app registration and assign it, as "Adding the student worker role" in `deploy/RUNBOOK.md` describes. Until then there are just no student workers.
  - Content export doesn't include review requests, which are workflow state.

## [0.7.0] - 2026-12-27

### Changed

- Uploaded images are now compressed on the server before they are stored. Photos are turned upright and scaled down to at most 1,600 pixels wide (6,400 high); JPEG is saved at quality 80 and WebP at 82; PNG stays lossless, so screenshot text stays sharp, and is scaled down only when that makes it smaller; animated GIFs and WebPs keep every frame. Each image keeps its format, and its own bytes are kept only when saving it again would gain nothing and the file holds nothing but the image. In tests, a 12-megapixel photo went from 3.1 MB to 144 KB, a Retina screenshot shrank by 30%, and full-size screenshots by 4% to 44%. The 5 MB upload limit is unchanged.
- Uploaded images' files are now stored on a new `article-images` volume (`/app/data/article-images`, or `ARTICLE_IMAGE_DIR`) instead of in PostgreSQL, which keeps the database and its backups small. The database keeps a record of each image with its type, size, SHA-256 checksum, and width and height. Image addresses don't change. Only `lib/article-image-store.ts` reads and writes the files, so an object store or CDN can replace it later. The audit log's upload entries also record the size the image was uploaded at and its width and height.
- Images uploaded before this release are moved from the database to the image volume when the new version first starts, byte for byte: they are not compressed again and keep their original size and metadata, since browsers keep an image by its address. Until each is moved it is served from the database. The server logs `Checked the article image store.` at each start with how many it moved.
- Cleanup of unused images now also removes their files, after their records are deleted, and removes files more than a day old that have no record, such as from an upload or import that failed partway.
- Image files are flushed to disk before their records are saved, so a power cut during an upload, import or the move from the database can't leave a record whose file is empty or missing.
- **Deploying:** needs database migration `018`, applied before the new app starts, as in the runbook's routine deploy. Compose creates the `article-images` volume on the next `up`. Back up the PostgreSQL volume and the image volume together from now on: each needs the other. Once this version has started, rolling back to 0.6.x shows every uploaded image as missing, because older releases read image bytes from the database; fix forward instead. The server must have an x86-64-v2 CPU (SSE4.2 and POPCNT) for sharp, the image library; on a virtual machine, use the `host` CPU type or `x86-64-v2`, not Proxmox's older `kvm64` or `qemu64`. Without it, uploads fail but the rest of the site keeps working. See "Uploaded images" in the README and `deploy/RUNBOOK.md`.

### Fixed

- The administration sign-in card is now centered on the page instead of sitting in the left half of it.
- The **Publication** card in the article editor no longer sticks to the top of the window on wide screens, where it covered **Article settings**, **Review schedule**, the history cards and **Move to trash** as you scrolled. It now scrolls with the page, and **Save** and **Review and publish** appear in the bar along the bottom of the window whenever the card's **Save** button is out of view. The bar stays shown while the review dialog it opened is open, so closing the dialog returns focus to its button.

### Security

- New uploads no longer keep their EXIF, GPS location, XMP, IPTC or colour profile data, nor comments, unknown chunks or data after the image, so a photo from a phone doesn't publish where it was taken or with what device. An upload is stored as it was sent only after a check of its structure finds nothing but the image in it. Images uploaded before this release keep theirs.
- Uploads are now fully decoded before they are stored, so a file that only starts like an image, or is cut short, is refused with "This image couldn't be read. Use a PNG, JPEG, GIF, or WebP image." Images over 50 megapixels are refused before decoding, as are animations over 50 megapixels across all their frames (such as more than 100 frames at 800 × 600), with "This animation is too large.", and uploads are processed one at a time, so large images can't exhaust the app container's memory.

## [0.6.1] - 2026-12-27

### Changed

- The CI workflow is now `.github/workflows/ci.yml`, named **CI** instead of **Deployment smoke tests**, since it runs every check, and its build smoke test script is now `.github/scripts/build-smoke.sh`. The job names are unchanged, so required status checks still match. The **Release** workflow now waits for the workflow named **CI**; the rename takes effect for releases once it reaches `main`.
- Files renamed or merged so their names match what they hold, with no change to how the site works:
  - The article server actions moved from `lib/admin/actions.ts` to `lib/admin/article-actions.ts`, like the other `*-actions.ts` files.
  - `lib/admin/image-references.ts` is merged into `lib/admin/image-cleanup.ts`, so the image locking that saves take and the cleanup that respects it are in one file.
  - The helpers that convert between the site's time zone and the admin forms' date and time values moved from `lib/site-alerts.ts` to `lib/date-format.ts`, with their tests.
  - The editor's Tiptap extensions moved from `components/article-extensions.ts` to `app/admin/articles/editor-extensions.ts`, next to the editor, their only user. Its alert node is now called `ArticleAlertNode`, so it no longer shares a name with the `ArticleAlert` component.
  - The error and not-found pages reuse the browse pages' heading, intro and focus styles instead of copies of them.
  - The `/articles` page function is now `AllGuidesPage`, and comments call it the All guides page.
  - Tests: `tests/search-no-results.test.tsx` is now `tests/fallback-pages.test.tsx`, since it also covers the error and not-found pages; `tests-db/content-import.test.ts` is now `tests-db/content-transfer-import.test.ts`; the `readLockedArticle` test moved to `tests-db/revisions.test.ts`; and the database tests no longer close the proxy's lookup pool a second time, since `tests-db/setup.ts` already does.

## [0.6.0] - 2026-12-27

### Added

- `/robots.txt` lets search engines crawl the public site and guide images but not the rest of `/api/`, and points them at the new `/sitemap.xml`, which lists the home page, **Topics**, each topic and subtopic with published guides, **All guides**, every published guide with the time it was last updated, and the accessibility statement. `/admin` stays crawlable so search engines can read its `noindex` and leave it out of results. The sitemap is built when it is requested, so the build still needs no database and newly published guides appear without a rebuild. Both use the production address, `https://kb.newhaven.edu`, on every stack.
- Pages now have a meta description for search results and link previews: the home page's intro line, "Guides for your University account, campus Wi-Fi, printing, and classroom technology.", unless the page has its own, as articles do. Page metadata resolves relative URLs against `https://kb.newhaven.edu`.
- When admin sign-in is off because a sign-in setting is missing or invalid, the server log says which one and why, such as `Admin sign-in is off: ENTRA_CLIENT_SECRET is not set.`, at most once a minute. It never logs the value. Nothing is logged when none of the settings is set.

### Changed

- The accessibility statement now ends with "Last reviewed Dec 23, 2026.", in the same date format as the rest of the site. Its wording is still a draft until the University's accessibility office signs it off; the runbook lists that sign-off as an open item before prod.
- The README, `deploy/RUNBOOK.md` and `deploy/monitoring/README.md` use the production hostname, `kb.newhaven.edu`, in place of the placeholder hostname, including the Entra redirect URI and `ADMIN_ORIGIN`.
- `deploy/monitoring/README.md` and the runbook now treat monitoring as decided: Uptime Kuma 2 with alerts in a Microsoft Teams channel. Teams alerts use a Teams Workflows webhook, since Office 365 connector webhooks were retired in May 2026; the guide says to add a co-owner to the workflow so alerts don't stop when its creator leaves, and to replace any workflow URL containing `logic.azure.com`, which stopped working on November 30, 2025. It uses Uptime Kuma 2, since 1.23.x's MessageCard was reported failing with Workflows webhooks and 2.x's Microsoft Teams notification sends an Adaptive Card. The generic Webhook fallback is gone, because its default body isn't a Teams card.
- The runbook, README and monitoring guide no longer assume Nginx Proxy Manager in production, since the production proxy isn't decided. The runbook's proxy step says what any proxy must do, including the README's rate limits, HSTS and request size limits, and keeps the Nginx Proxy Manager steps for the case where production uses it.
- The **Contact the Help Desk** panel and the accessibility statement's **Report a barrier** section now list who to call or email: the **Help Desk** for faculty and staff ((203) 932-8324, option 4, help@newhaven.edu, Monday to Friday, 8:30 a.m. to 4:30 p.m.) and **Student Technical Support** for students ((203) 932-8324, option 3, studenttechsupport@newhaven.edu, Monday to Friday, 8:30 a.m. to 4:30 p.m., Maxcy Hall, Room 109). The phone numbers and addresses are links that start a call or an email. The link to the IT support page now reads **All IT support contacts**, since that page lists the other IT teams. In the search dialog, the message and panel shown when nothing matches scroll on their own, so the search field and footer stay in view.
- The **A to Z** page is now called **All guides** in the header, its heading, its breadcrumb and the browser tab. It still lists every guide alphabetically, at the same address (`/articles`). When a search finds nothing, its link reads **See all guides**.
- **Import / Export** is now for administrators only. Editors no longer see it in the admin menu, and its page and the import and export route refuse them.
- An import in **Update existing content** mode skips topics and articles that already match the file, so importing the same file again no longer changes their **Updated** date or adds revisions and audit log entries. The preview counts them as skipped.
- Changing only the review owner or due date of an unpublished article saves just those, without a new revision and without changing its last editor, as it already did for published articles.
- The topic and service alert forms now ask before you leave with unsaved edits, as the article editor does, and **Move to trash** in the article editor warns that your unsaved edits will be lost.
- Success messages in the admin area, such as "Saved", no longer come back when you reload the page or open its address again.
- The release link in **What's new** now reads, for example, "v0.5.0 notes on GitHub" and opens that version's notes in `CHANGELOG.md`, which exist on dev builds too, instead of a release that exists only once the version reaches `main`.
- The **Release** workflow now runs only after CI passes on a push to `main`, and tags the commit CI checked. A manual run releases `main`'s newest commit only if CI passed on it. The change takes effect once `release.yml` is on `main`.
- CI's production smoke test job is now called **Production build smoke test** instead of **PostgreSQL fresh**. Update any branch protection rule that requires the old check.
- Server errors from admin actions and routes are now logged as JSON lines like the rest of the app's log, with a database error's SQLSTATE code (such as `23505`) and the table, column or constraint it names, and a failure that repeats on every public request, such as search while the database is down, is logged at most once a minute with a count of the lines skipped.

### Fixed

- The not-found and error pages now have their own browser tab titles, "Page not found" and "Something went wrong", instead of keeping the previous page's.
- Editing a service alert whose start was left as "now" no longer moves its start time or records a start time change in the audit log when only the message changed.
- **Version history** no longer fails to open from an address with a malformed `#` part.
- Relative links in the changelog now open on GitHub instead of under `/admin` in **What's new** and **Version history**.
- The search results page quotes and fills in the search box with the query as it was searched, with extra spaces removed and cut to 100 characters, and treats a query of only spaces or NUL characters as no query.
- The search dialog highlights matching words only where a word starts, as the search matches them, so "on" is no longer highlighted inside "phone".
- Opening a link in a new tab or window, with a modifier key or another mouse button, no longer moves keyboard focus on the next topic page this tab shows, such as after going Back, as if you had followed the link here.
- Search result titles are now headings one level below the result count, so screen readers list them under it. The import summary heading is a heading again, and screen readers announce the import or preview result separately.

### Security

- The `Content-Security-Policy` header now also blocks plugins (`object-src 'none'`) and `<base>` tags (`base-uri 'none'`), and only lets forms submit to this site (`form-action 'self'`).
- The `/search` results page is now rate-limited at Nginx Proxy Manager with the search dialog's requests, 10 a second with a burst of 50 per client between them. Existing Nginx Proxy Manager instances need the new `/search` line in `http_top.conf` (see "Rate limits" in the README).
- GitHub Actions in the workflows are pinned to full commit SHAs instead of version tags.

## [0.5.0] - 2026-12-27

### Added

- An **A to Z** page (`/articles`, where **All guides** was) listing every published guide once, by title, under the letter it starts with, in up to three columns. A row of letters at the top jumps to each letter, letters with no guides are greyed out, and each letter has a **Back to letters** link. Accents are ignored, so "École" is listed under E, and titles that start with a number are listed under 0–9.

### Changed

- **Topics** now shows what **All guides** showed: the topic list, with the number of guides in each, beside every published guide's title, grouped under its topics and subtopics. Each topic's page, such as `/topics/printing`, is the same view with that topic chosen and its name as the page heading, and the breadcrumb reads, for example, "Home › Topics › Printing". Topic pages no longer show each guide's summary, so more guides fit on the screen.
- The header links are now **Topics**, **A to Z** and **Help Desk**. On an article, the header marks **Topics**, where articles are filed, as the section you're in.
- On the home page, the link beside **Browse by topic** is now **All topics** and goes to **Topics**.
- When a search finds nothing, the **See all guides** link is now **Browse guides A to Z**.
- The topic chosen in the topic list is marked by its shaded background and bold text only, without the blue bar on its left edge.
- After choosing a topic, keyboard focus moves to the same topic in the new topic list, or, after any other link to a topic page (including the home page topic cards and an article's breadcrumb), to the new page heading, so screen readers end on the new topic's name. Screen readers no longer hear a separate "Showing …" message. The topic list's heading is now **Choose a topic**, so it doesn't repeat the **Topics** page heading.

### Removed

- **All guides**. Links to a topic on it, such as `/articles?topic=printing`, now go to that topic's page, `/topics/printing`.

## [0.4.0] - 2026-12-26

### Changed

- **All guides** now lists every published guide by title, grouped under its topics and subtopics, in two columns on wider screens, instead of one long A to Z list with summaries. A guide listed under several topics appears under each but is counted once.
  - A **Topics** list beside the guides, with the number of guides in each, narrows the page to one topic or subtopic. Each topic also has an **Only this topic** link, shown as a chevron on the smallest phones. A chosen topic or subtopic shows its description.
  - The address changes when you choose (for example `/articles?topic=printing`), so a narrowed list can be bookmarked or shared, and the breadcrumb and the browser tab name the topic, such as "Home › All guides › Printing".
  - On phones the topic list is a **Showing … Change** menu at the top of the page, and a narrowed list starts with a smaller heading so more guides fit on the first screen.
  - After each choice, screen readers hear what's now shown, such as "Showing Printing" and the number of guides, and if the link you chose went away with the old list, keyboard focus moves to the new heading instead of being lost. While a topic is chosen, the header marks **All guides** as the section you're in rather than the current page.
- On phones and on touch screens of any size, including tablets, the topic and guide links on **All guides**, and the breadcrumb links there and on **Topics**, topic pages, search results and the accessibility statement, are at least 44 pixels tall, so they are easier to tap.

### Removed

- The **Recently updated** list on the home page. The page now goes from the topics and **Common tasks** straight to **Contact the Help Desk**. The search box still suggests recently updated articles before anything is typed, and the not-found page still lists them.

### Fixed

- Screen readers name the header's logo link by the words it shows, "University of New Haven Knowledge Base", followed by "home", instead of "IT Knowledge Base homepage", so it can be found by what it says, for example with voice control. The header's search button now also tells screen readers its keyboard shortcut, Ctrl K or ⌘K, and shows "Ctrl K" instead of the Mac-only "⌃K" on other computers.
- The home page search box is named by its visible hint, "Search by task, service, or error", instead of "Search the knowledge base", for the same reason.

## [0.3.0] - 2026-12-25

### Added

- An empty production seed (`db/prod-seed.sql`), so a new production database starts with no sample content and is filled with the admin JSON import.
- A production runbook (`deploy/RUNBOOK.md`) covering the first deployment, routine deploys, rollback, rotating the Microsoft sign-in secret, removing an editor and upgrading PostgreSQL, plus the open items before launch.
- Server error logging: errors in pages, server actions and routes are logged as JSON lines with the version, build number and the error digest shown on the error page, and failed admin sign-ins log Microsoft's error code, such as an expired client secret. Logs leave out request bodies, cookies, tokens, search queries and email addresses.
- An uptime monitoring guide (`deploy/monitoring/README.md`) listing what to check, how often and when to alert, with an example Uptime Kuma setup that alerts a Teams channel or email.
- A **Contact the Help Desk** panel after every article, styled like the feedback question above it, on the not-found and error pages and when a search finds nothing, with links to submit a ticket in the KACE portal and to the Help Desk's contact information. Because a ticket can't be started from a link, it has a **Copy link to this page** button so the link can be pasted into the ticket, except on the error page and after a search that finds nothing, where the link wouldn't help.
- An accessibility statement (`/accessibility`), linked from the footer, with how to report an accessibility barrier.
- Paste or drop a screenshot into the article editor to add it: the editor asks for alt text, then uploads the image and inserts it where it was pasted or dropped.
- Tables in articles, with a header row, added and edited from the editor toolbar. Articles show them in a region that can be scrolled sideways with the keyboard, with the first column kept in view and the edges shaded while columns are hidden, and their text is included in search. On phones the first column is narrower and the others wider, so words in cells don't break and rows need fewer lines.
- **Was this article helpful?** under every article. After **No**, visitors can pick one of four fixed reasons; there is no text box. Editors and administrators see the last 30 days on the admin dashboard, with a **Least helpful** list and the reasons given. Each browser can answer once per article per day, remembered in the browser itself, so readers who share a campus network address can each answer; the server only caps answers per address and the number of addresses per article each day, and an article needs answers on at least 5 reader-days (different addresses each day, added up over the 30 days) to be listed as least helpful, which stops one address from listing it within a day; the list is a signal for editors, not proof. Only daily counts are stored, including how many addresses answered, for up to 400 days.
- Service alerts: administrators can post a banner, such as a planned outage, that shows at the top of every page between its start and end times. Each alert is an outage, warning or notice with a short plain-text message and an optional `https://` link. If the database can't be reached, pages keep showing the alerts last read. Outages are announced to screen readers; at most three alerts show at once. Pages that are already open pick up new and ended alerts when the visitor moves to another page, searches or returns to the tab, at most every 30 seconds; a check asked for sooner runs when the 30 seconds are up.
- An audit log for administrators (**Admin → Activity**): who created, saved, published, unpublished, restored, renamed, reviewed or deleted an article or changed its topics or review settings, who changed topics and service alerts, imports and exports, image uploads, and accounts' first sign-ins and role changes, with the person's name and role at the time and the old and new values of short fields such as titles, URL slugs, topics and review dates. Topics are named by their title at the time, such as "from Software to Wi-Fi & Network". Article bodies, email addresses, IP addresses and tokens are never recorded. Each event is saved in the same transaction as its change, repeated draft saves by one person are merged, and the page filters by person, action, article and date. Editors can't see it. Events are kept for 730 days. Needs database migration `016`.
- A 30-day trash for articles (**Admin → Trash**, administrators only). A deleted article is kept, unpublished, with its history, working draft, old URLs, topics, feedback and images. **Trash** shows whether each article was published and the days left before permanent deletion, red with a warning sign at 3 days or fewer and amber with a clock at 7 or fewer. Administrators can restore it, as a draft even if it was published, or delete it permanently; after 30 days in the trash it is deleted permanently when an administrator opens **Trash** or moves another article there. While in the trash, an article's slug and old URLs stay reserved, it can't be edited, imports that match it are refused, exports leave it out, and a topic it uses can't be deleted. Moving to the trash, restoring and permanent deletion are recorded in the audit log. Needs database migration `017`.
- The admin article list marks an article whose review date has come with **Review overdue** or **Review due today** in its Status column: the same articles the **Due for review** filter shows, counted by the Eastern Time day.

### Changed

- Deleting an article now moves it to the trash instead of removing it at once: **Delete article** is now **Move to trash**, still for administrators only.
- Docker Compose rotates each container's log at 10 MB, keeps 5 files, and limits each container's memory and CPU, 1 GiB and one CPU by default.
- The health check (`/api/health`) reports the database as unavailable after 2 seconds instead of waiting for it.
- After a search, focus moves to the number of results so screen readers announce it.
- The not-found and error pages use the site's colors in light and dark themes.
- Article text, including alerts and accordion sections, is now full size and full contrast, matching numbered steps and tables.
- An article's breadcrumb no longer repeats the article title, which is already the page heading. On phones it is a single link back to the article's topic.
- Breadcrumbs show the pages you can go back to in the link color and the current page in plain bold text, instead of the other way round.
- The main navigation uses the same names everywhere: **Topics**, **All guides** and **Help Desk**. The desktop navigation now also links to **All guides**, marks the section you're in, and the **All articles** page is now called **All guides**. The phone menu shows the same links, with the external-link icon on **Help Desk**.
- On phones, the header's search and menu buttons are larger (44 pixels), and the dark mode switch is in the menu.
- The home page's help band is now called **Contact the Help Desk** and starts with the same line as the panel on other pages, "Can’t find an answer in the guides? Submit a ticket." It says what its button does, **Submit a ticket**, sits after **Recently updated**, and stacks on phones.
- The home page's topics are one column of compact rows on phones.
- A topic page's heading is more compact on phones, with the icon beside the title and the number of articles as plain text, so the first articles show on the first screen.
- The article editor keeps **Save** and **Review and publish** in reach: the **Publication** card is first beside the body and stays in view while you scroll on wider screens at least 640 pixels tall, with the other settings scrolling with the page under it and the card scrolling inside itself when it's taller than the window. On phones, tablets and shorter windows the two buttons also sit in a bar at the bottom of the window. The formatting toolbar stays at the top of the body while you scroll, fits on one row on a laptop, and is one row that scrolls sideways on phones, shaded at each end while buttons are hidden past it; the link and image panels open just under it, next to the button that opened them.
- On phones, the admin menu is one row that scrolls sideways instead of five rows, with your name and **Sign out** always shown in a row under it. Each end of the row fades while there are more links that way, and a link you reach with the keyboard scrolls clear of the fade. The menu opens scrolled to the current page.
- The admin menu and the status tabs on the **Articles** page show the current one the same way: a raised pill like a selected tab, with its name in bold, instead of a tint.
- Every time in the admin area, including article and revision history, users, the version details and the trash, is shown in Eastern Time with its zone, such as "EST", instead of some pages using UTC. Dates on the admin article list are the Eastern Time day.
- **All guides**, topic pages and search results list guides as one column of rows instead of a grid of cards, so they read from top to bottom in order, with no gaps beside short cards. **All guides** also shows each guide's topic, and search results are no wider than the text above them.
- A search that finds nothing now says so in a heading, suggests how to search again, links to **Browse topics** and **All guides**, and lists recently updated articles, which the not-found page now shows as the same kind of list.
- An article's **On this page** outline ends with a link to the **Contact the Help Desk** panel. On narrower screens the outline opens from a taller row with a chevron instead of the browser's triangle.
- Article titles are smaller on phones and balance their lines, so a long title takes fewer lines.
- Breadcrumbs on every page are a navigation landmark with the same name, "Breadcrumbs".
- On the narrowest phones, the home page's search box shows a shorter hint, "Search by task or error", instead of cutting it off, and "Wi-Fi" in **Common tasks** and the home page's topics no longer breaks at its hyphen.
- On topic pages, the chevron after a subtopic's name always sits right after the name, instead of moving to the far edge when the name wraps.
- Admin tables take less room on phones: each row's buttons sit in a row of their own at the end of the card, without an "Actions" label, and **First published**, **Subtopics** and **Sort order** are left out unless the list is sorted by them. On the article list, the status shows without a label, and the author is left out when they also made the last edit, which then reads **Last edited by author**.
- The buttons at the end of admin table rows on the article list, **Topics**, **Service alerts** and **Trash** share one outlined style with a clearly visible edge, on one line on wider screens and 44 pixels tall on phones. The icon buttons (**Edit**, **Mark reviewed**, **Move to trash** and **Delete**) show their name when you point at them or move to them with the keyboard. Buttons that delete turn red only then.
- The admin **Topics** list shows topics as a tree: each topic's subtopics are indented under it, ordered by sort order within each level. Sorting by a column shows a flat list, as before, and sorting by sort order again returns to the tree.
- In the article editor, a long title wraps onto more lines instead of being cut off, and the **Summary** box grows to fit its text. **Enter** in the title still saves the draft, and line breaks pasted into it become spaces.
- Admin forms: hints under fields are no longer bold, fields side by side line up at the top, and admin tables align each row's cells to the top.

### Fixed

- Public "Updated" dates show the day the edit was made in Connecticut. An article edited after 7 PM Eastern used to show the next day's date.
- Code examples in articles that scroll sideways can now be reached and scrolled with the keyboard.
- Each set of content tabs in an article has its own name for screen readers, taken from the heading before it, instead of every set being called "Article tabs".
- Content tab labels in articles, such as "Chromebook", no longer break in the middle of a word; a row of tabs wider than the page scrolls sideways instead.
- The home page artwork no longer overlaps the heading and search box on tablets; it is hidden below 1,070 pixels wide.

### Security

- Every response now tells browsers not to guess content types, sends only the site's origin as the referrer to other sites, and turns off browser features the knowledge base doesn't use, such as the camera, microphone and location.

## [0.2.1] - 2026-12-24

### Added

- Public knowledge base of articles and topics stored in PostgreSQL, with topic and subtopic listings, configurable topic icons, breadcrumbs, an "On this page" outline, and light and dark themes.
- Search as you type and a search results page, plus **Search insights** for administrators, which lists popular searches that found nothing.
- Admin area with Microsoft Entra ID sign-in. Editors create and edit articles and topics; administrators can also delete content and see users and article attribution.
- Rich-text article editor with headings, lists, links, code, content tabs, accordions and alerts, and images by HTTPS address or upload, each with required alt text.
- Drafts, working drafts of published articles, draft preview, revision history with restore, review before publishing, and review owners and due dates.
- Permanent redirects from an article's previous URLs when its URL changes, and real 404 responses for unknown articles and topics.
- Bulk import and export of topics, articles, their images and redirects as JSON, with a preview before applying.
- Docker image and Docker Compose stacks for development and production, a PostgreSQL 19 image that sets up a new database, and a health check.
- Rate limits for Nginx Proxy Manager on sign-in, search and form submissions.
- Unit, component and PostgreSQL tests, and GitHub Actions checks that build the app without a database and smoke-test it.
- A version line at the end of every signed-in admin page, such as `v0.1.0 (build 64)`, where the build number is the number of commits in the build's history. Hover over or focus it for the build time and commit; select it to see what changed in this version.
- A **Version history** page in the admin area that lists the changes in every version, with a link to the releases on GitHub.
- This changelog, which sets the version the app shows, and a GitHub workflow that tags and publishes a GitHub release when a new version reaches `main`.

### Security

- Pages refuse framing, uploaded images are served with a restrictive content security policy, and links in articles are limited to safe address types.

## [0.1.7] - 2026-12-23
### Added
- Component, unit, and DB tests for GitHub.
- Initial version history.

### Removed
- Unused code from previous builds.


## [0.1.6] - 2026-12-22
### Fixed
- Docker optimization.

### Security
- Updated dependencies.

## [0.1.5] - 2026-11-29
### Changed
- Improved article publishing, review, and search.

## [0.1.4] - 2026-11-27
### Added
- Tailwind CSS.
- Bulk import and export of articles.
- HeroUI components.

## [0.1.3] - 2026-11-25
### Added
- Admin pages with Entra ID login.

### Changed
- References to Help Desk.

## [0.1.2] - 2026-11-24
### Changed
- Upgraded PostgreSQL 17 to PostgreSQL 19


## [0.1.1] - 2026-11-23
### Changed
- DB from MongoDB to PostgreSQL 17.
- Updated Docker network.

### Deprecated
- MongoDB.

## [0.1.0] - 2026-11-21

### Changed
- Switched design of application.

### Added
- Dockerfile for easier deployment.

## [0.0.1] - 2026-10-06

### Added
- Initial application using nextjs 16.

[Unreleased]: https://github.com/jcella-newhaven-edu/unewhaven-kb/compare/v0.11.3...HEAD
[0.11.3]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.11.3
[0.11.2]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.11.2
[0.11.1]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.11.1
[0.11.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.11.0
[0.10.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.10.0
[0.9.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.9.0
[0.8.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.8.0
[0.7.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.7.0
[0.6.1]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.6.1
[0.6.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.6.0
[0.5.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.5.0
[0.4.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.4.0
[0.3.0]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.3.0
[0.2.1]: https://github.com/jcella-newhaven-edu/unewhaven-kb/releases/tag/v0.2.1
