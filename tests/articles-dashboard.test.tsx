import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminArticleSummary } from "@/lib/admin/articles";
import type { AdminSession } from "@/lib/admin/auth";
import { forgetTableViewChoices } from "@/app/admin/table-view";
import { axeViolations } from "./axe";

// The Articles dashboard, rendered with its data mocked: AdminGate's render callback is called
// directly with a session, since jsdom can't render async server components.

const data = vi.hoisted(() => ({
  articles: [] as AdminArticleSummary[],
  // Null makes the view count query fail.
  views: new Map<string, { total: number; recent: number }>() as Map<string, { total: number; recent: number }> | null,
  // The browser's cookies, as the server reads them.
  cookies: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => data.cookies.has(name) ? { name, value: data.cookies.get(name)! } : undefined }),
}));

vi.mock("@/lib/admin/articles", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/articles")>(),
  listAdminArticles: async () => data.articles,
}));
vi.mock("@/lib/data/article-feedback", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/article-feedback")>(),
  listArticleFeedback: async () => ({ articles: [], leastHelpful: [] }),
}));
vi.mock("@/lib/data/article-views", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/article-views")>(),
  listArticleViews: async () => {
    if (!data.views) throw new Error("views unavailable");
    return data.views;
  },
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("@/lib/admin/review-actions", () => ({ markArticleReviewed: vi.fn() }));
vi.mock("@/lib/admin/article-actions", () => ({ trashArticle: vi.fn(), duplicateArticle: vi.fn() }));
vi.mock("@/app/admin/shell", () => ({
  AdminPage: ({ children }: { children: ReactNode }) => children,
  AdminGate: () => null,
  AdminHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
  AdminCreateLink: () => null,
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));

const { default: AdminIndex } = await import("@/app/admin/page");

const pat: AdminSession = { id: "pat", displayName: "Pat Editor", email: null, role: "editor" };
const alex: AdminSession = { id: "alex", displayName: "Alex Admin", email: null, role: "admin" };
const sam: AdminSession = { id: "sam", displayName: "Sam Student", email: null, role: "student_worker" };

// Due dates far in the past and future, so the test doesn't depend on today's date.
const overdue = "2020-01-15";
const upcoming = "2999-01-15";

function article(slug: string, fields: Partial<AdminArticleSummary> = {}): AdminArticleSummary {
  return {
    slug,
    title: `Article ${slug}`,
    summary: "",
    topicSlug: "it",
    topicSlugs: ["it"],
    topicTitle: "IT",
    topics: [{ slug: "it", title: "IT" }],
    published: true,
    updated: new Date("2026-12-01T15:00:00Z"),
    authorName: null,
    authorId: null,
    lastEditorName: null,
    lastEditorId: null,
    publishedAt: new Date("2026-11-01T15:00:00Z"),
    updatedToken: "2026-12-01T15:00:00.000000Z",
    ownerId: null,
    ownerName: null,
    ownerAssigned: false,
    reviewDueOn: null,
    reviewToken: "1",
    lastReviewedAt: null,
    lastReviewerName: null,
    workingDraftUpdated: null,
    workingDraftToken: null,
    workingDraftEditorName: null,
    workingDraftEditorId: null,
    workingDraftMine: false,
    reviewRequest: null,
    audience: "everyone",
    ...fields,
  } as AdminArticleSummary;
}

const ownedBy = (session: AdminSession, reviewDueOn: string | null) => ({
  ownerId: session.id, ownerName: session.displayName, ownerAssigned: true, reviewDueOn,
});

async function renderDashboard(query: Record<string, string>, session: AdminSession) {
  const page = AdminIndex({ searchParams: Promise.resolve(query) }) as ReactElement<{ children: ReactElement<{
    render: (session: AdminSession) => Promise<ReactNode>;
  }> }>;
  const content = await page.props.children.props.render(session);
  return render(<>{content}</>);
}

const rowTitles = () => within(screen.getByRole("table", { name: "Articles" }))
  .getAllByRole("rowheader").map((cell) => within(cell).getAllByRole("link")[0].textContent);
const myReviews = () => screen.getByRole("link", { name: /^My reviews/ });
const dueForReview = () => screen.getByRole("link", { name: /^Due for review/ });

beforeEach(() => {
  forgetTableViewChoices();
  data.views = new Map();
  data.cookies = new Map();
  data.articles = [
    article("mine-overdue", { ...ownedBy(pat, overdue), lastReviewedAt: new Date("2025-01-10T15:00:00Z") }),
    article("mine-upcoming", ownedBy(pat, upcoming)),
    article("alex-overdue", ownedBy(alex, overdue)),
    article("unowned", { reviewDueOn: overdue }),
    article("mine-also-overdue", { ...ownedBy(pat, overdue), published: false }),
  ];
});

describe("the Articles dashboard's My reviews view", () => {
  it("opens a plain visit on My reviews for someone who owns articles due for review", async () => {
    await renderDashboard({}, pat);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(myReviews().textContent).toBe("My reviews 2");
    expect(dueForReview().getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: "Owner: Pat Editor" })).toBeTruthy();
    expect(rowTitles()).toEqual(["Article mine-overdue", "Article mine-also-overdue"]);
    // Turning it off must not land on /admin again, which would open on My reviews.
    expect(myReviews().getAttribute("href")).toBe("/admin?owner=all");
  });

  it("still opens on My reviews when the address holds only a notice", async () => {
    await renderDashboard({ reviewed: "1" }, pat);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Review recorded.")).toBeTruthy();
  });

  it("says which page someone was sent from when their role can't open it, and takes the notice out of the address", async () => {
    window.history.replaceState(null, "", "/admin?denied=users");
    await renderDashboard({ denied: "users" }, pat);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toBe("You don’t have access to Users.");
    // A notice, not a filter: the visit still opens on My reviews.
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    await waitFor(() => expect(window.location.search).toBe(""));
    cleanup();

    await renderDashboard({ denied: "getting-started" }, sam);
    expect(screen.getByText("You don’t have access to Getting started.")).toBeTruthy();
    cleanup();

    // An administrator can open Users, and the address's own text is never shown.
    await renderDashboard({ denied: "users" }, alex);
    expect(screen.queryByText(/access/)).toBeNull();
    cleanup();
    await renderDashboard({ denied: "<b>Payroll</b>" }, pat);
    expect(screen.queryByText(/access|Payroll/)).toBeNull();
    cleanup();
    await renderDashboard({ denied: "toString" }, pat);
    expect(screen.queryByText(/access/)).toBeNull();
  });

  it("shows every article when the address has a filter, with My reviews off and counted", async () => {
    await renderDashboard({ owner: "all" }, pat);
    expect(myReviews().hasAttribute("aria-current")).toBe(false);
    expect(myReviews().textContent).toBe("My reviews 2");
    expect(dueForReview().textContent).toBe("Due for review 4");
    expect(rowTitles()).toHaveLength(5);
    expect(myReviews().getAttribute("href")).toBe("/admin?review=due&owner=pat");
    // Links that would otherwise have no filters keep owner=all.
    expect(screen.getByRole("link", { name: /^All articles/ }).getAttribute("href")).toBe("/admin?owner=all");
  });

  it("keeps the other filters when turned on or off", async () => {
    await renderDashboard({ status: "published", review: "due", owner: "pat" }, pat);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(rowTitles()).toEqual(["Article mine-overdue"]);
    expect(myReviews().getAttribute("href")).toBe("/admin?status=published");
  });

  it("opens on every article for someone with no reviews due, offering My reviews with a count of 0", async () => {
    data.articles = data.articles.filter(({ slug }) => slug !== "mine-overdue" && slug !== "mine-also-overdue");
    await renderDashboard({}, pat);
    expect(myReviews().hasAttribute("aria-current")).toBe(false);
    expect(myReviews().textContent).toBe("My reviews 0");
    expect(rowTitles()).toHaveLength(3);
    expect(screen.getByRole("link", { name: /^All articles/ }).getAttribute("href")).toBe("/admin");
  });

  it("says when none of your articles are due, with a way back to every article", async () => {
    data.articles = [article("mine-upcoming", ownedBy(alex, upcoming))];
    await renderDashboard({ review: "due", owner: "alex" }, alex);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("None of your articles are due for review.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show all articles" }).getAttribute("href")).toBe("/admin");
  });

  it("doesn't blame your articles when the status tab hides your reviews, and offers a way out of each filter", async () => {
    // Pat's two due articles: one published, one a draft. The Working drafts tab hides both.
    await renderDashboard({ status: "working", review: "due", owner: "pat" }, pat);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(myReviews().textContent).toBe("My reviews 2");
    expect(screen.queryByText("None of your articles are due for review.")).toBeNull();
    expect(screen.getByText("None of your articles due for review match this status.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show all statuses" }).getAttribute("href")).toBe("/admin?review=due&owner=pat");
    // Every filter goes, not only My reviews; owner=all keeps it from opening on My reviews again.
    expect(screen.getByRole("link", { name: "Show all articles" }).getAttribute("href")).toBe("/admin?owner=all");
  });

  it("counts only the reviews in the chosen audience, as the list it opens shows", async () => {
    data.articles[0] = { ...data.articles[0], audience: "students" };
    await renderDashboard({ owner: "all", audience: "faculty_staff" }, pat);
    expect(myReviews().textContent).toBe("My reviews 0");
    expect(dueForReview().textContent).toBe("Due for review 0");
    cleanup();

    await renderDashboard({ owner: "all", audience: "students" }, pat);
    expect(myReviews().textContent).toBe("My reviews 1");
    expect(myReviews().getAttribute("href")).toBe("/admin?review=due&owner=pat&audience=students");
    cleanup();

    await renderDashboard({ review: "due", owner: "pat", audience: "students" }, pat);
    expect(myReviews().textContent).toBe("My reviews 1");
    expect(rowTitles()).toEqual(["Article mine-overdue"]);
  });

  it("says when the audience filter hides your reviews, with a way out of it", async () => {
    await renderDashboard({ review: "due", owner: "pat", audience: "students" }, pat);
    expect(myReviews().getAttribute("aria-current")).toBe("true");
    expect(myReviews().textContent).toBe("My reviews 0");
    expect(screen.getByText("None of your articles due for review have this audience.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Clear audience filter" }).getAttribute("href")).toBe("/admin?review=due&owner=pat");
    expect(screen.getByRole("link", { name: "Show all articles" }).getAttribute("href")).toBe("/admin?owner=all");
  });

  it("keeps the sort when showing all articles, since the sort hides nothing", async () => {
    await renderDashboard({ status: "working", review: "due", owner: "pat", sort: "title", dir: "asc" }, pat);
    expect(screen.getByRole("link", { name: "Show all articles" }).getAttribute("href")).toBe("/admin?sort=title&dir=asc");
  });

  it("marks a toggle that's on with a tick and bold text as well as aria-current", async () => {
    await renderDashboard({ review: "due" }, pat);
    // My reviews is off (owner isn't Pat) and Due for review is on.
    expect(myReviews().hasAttribute("aria-current")).toBe(false);
    expect(myReviews().querySelector("svg")).toBeNull();
    expect(myReviews().className).toContain("aria-[current=true]:font-bold");
    expect(dueForReview().getAttribute("aria-current")).toBe("true");
    const tick = dueForReview().querySelector("svg");
    expect(tick?.getAttribute("aria-hidden")).toBe("true");
    expect(dueForReview().textContent).toBe("Due for review 4");
  });

  it("isn't offered to student workers, who can't own reviews, and doesn't open on it for them", async () => {
    data.articles.push(article("sam-overdue", ownedBy(sam, overdue)));
    await renderDashboard({}, sam);
    expect(screen.queryByRole("link", { name: /^My reviews/ })).toBeNull();
    expect(dueForReview().hasAttribute("aria-current")).toBe(false);
    expect(rowTitles()).toHaveLength(6);
  });

  it("has no axe violations", async () => {
    const { container } = await renderDashboard({}, pat);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the Articles dashboard's Last reviewed column", () => {
  beforeEach(() => {
    data.articles = [
      article("recent", { lastReviewedAt: new Date("2026-12-20T15:00:00Z"), lastReviewerName: "Alex Admin" }),
      article("never"),
      article("old", { lastReviewedAt: new Date("2025-03-01T15:00:00Z"), lastReviewerName: null }),
    ];
  });

  it("sorts by the last review, oldest and never reviewed first", async () => {
    await renderDashboard({ owner: "all" }, alex);
    const header = screen.getByRole("columnheader", { name: /Last reviewed/ });
    expect(within(header).getByRole("link").getAttribute("href")).toBe("/admin?sort=reviewed&dir=asc");
    document.body.replaceChildren();

    await renderDashboard({ sort: "reviewed", dir: "asc" }, alex);
    expect(screen.getByRole("columnheader", { name: /Last reviewed/ }).getAttribute("aria-sort")).toBe("ascending");
    expect(rowTitles()).toEqual(["Article never", "Article old", "Article recent"]);
    document.body.replaceChildren();

    await renderDashboard({ sort: "reviewed", dir: "desc" }, alex);
    expect(rowTitles()).toEqual(["Article recent", "Article old", "Article never"]);
  });

  it("shows the date and, to administrators, who reviewed it, labelled for phone cards", async () => {
    const { container } = await renderDashboard({}, alex);
    const cells = [...container.querySelectorAll<HTMLElement>('td[data-label="Last reviewed"]')].map((cell) => cell.textContent);
    expect(cells).toEqual(["Dec 20, 2026Alex Admin", "Not reviewed yet", "Mar 1, 2025Reviewer not recorded"]);
  });

  it("leaves the reviewer's name out for editors", async () => {
    // The query gives editors no reviewer names; the cell doesn't ask for one either.
    data.articles[0] = { ...data.articles[0], lastReviewerName: null };
    const { container } = await renderDashboard({}, pat);
    const cells = [...container.querySelectorAll<HTMLElement>('td[data-label="Last reviewed"]')].map((cell) => cell.textContent);
    expect(cells).toEqual(["Dec 20, 2026", "Not reviewed yet", "Mar 1, 2025"]);
  });
});

describe("the Articles dashboard's Duplicate row action", () => {
  beforeEach(() => {
    data.articles = [
      article("live"),
      article("drafted", { workingDraftUpdated: new Date("2026-12-02T15:00:00Z"), workingDraftToken: "2026-12-02T15:00:00.000000Z", workingDraftTitle: "Drafted title" }),
    ];
  });

  it.each([["student workers", sam], ["editors", pat], ["administrators", alex]])("is offered to %s on every row, in its More actions menu", async (_name, session) => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, session);
    expect(screen.getAllByRole("button", { name: /^More actions for / }).map((button) => button.getAttribute("aria-label")))
      .toEqual(["More actions for Article live", "More actions for Article drafted"]);
    for (const name of ["Article live", "Article drafted"]) {
      await user.click(screen.getByRole("button", { name: `More actions for ${name}` }));
      const menu = await screen.findByRole("menu", { name: `More actions for ${name}` });
      expect(within(menu).getByRole("menuitem", { name: "Duplicate" })).toBeTruthy();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
  });

  it("copies the working draft when there is one, naming the copy after its title", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, sam);

    await user.click(screen.getByRole("button", { name: "More actions for Article drafted" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Duplicate" }));
    const dialog = await waitFor(() => screen.getByRole("alertdialog", { name: "Duplicate this article?" }));
    expect(dialog.textContent).toContain("This copies the working draft of Article drafted into a new private draft called Drafted title (copy)");
    expect((dialog.querySelector("input[name=draftToken]") as HTMLInputElement).value).toBe("2026-12-02T15:00:00.000000Z");
    expect(await axeViolations(dialog)).toEqual([]);
  });
});

describe("the Articles dashboard's row actions", () => {
  beforeEach(() => {
    data.articles = [article("live"), article("draft", { published: false })];
  });

  const menuItems = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(screen.getByRole("button", { name: `More actions for ${name}` }));
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem").map((item) => item.textContent);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    return items;
  };

  it("shows Edit on every row, with the rest in More actions by role", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, alex);
    expect(screen.getByRole("link", { name: "Edit Article live" }).getAttribute("href")).toBe("/admin/articles/live");
    expect(await menuItems(user, "Article live")).toEqual(["Mark reviewed", "Duplicate", "View live page", "Move to trash"]);
    expect(await menuItems(user, "Article draft")).toEqual(["Mark reviewed", "Duplicate", "Move to trash"]);
    cleanup();

    await renderDashboard({ owner: "all" }, pat);
    expect(await menuItems(user, "Article live")).toEqual(["Mark reviewed", "Duplicate", "View live page"]);
    cleanup();

    await renderDashboard({ owner: "all" }, sam);
    expect(await menuItems(user, "Article live")).toEqual(["Duplicate", "View live page"]);
  });
});

describe("the Articles dashboard's column view", () => {
  beforeEach(() => {
    data.articles = [article("one"), article("two")];
  });

  const viewStyle = (container: HTMLElement) => container.querySelector('[data-table-view="articles"] style')?.textContent ?? "";

  it("shows every column at its default width without a cookie", async () => {
    const { container } = await renderDashboard({ owner: "all" }, alex);
    expect(viewStyle(container)).not.toContain("display:none");
    expect(viewStyle(container)).toContain('th[data-col="status"]{width:10.875rem}');
    // Every cell of a column carries its id, so hiding the column hides the cells too.
    expect(container.querySelectorAll('[data-col="views"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-col="title"]')).toHaveLength(3);
  });

  it("renders the view from the cookie on the first render", async () => {
    data.cookies.set("kb-admin-articles-view", "v1.h-author-views.w-status:200");
    const { container } = await renderDashboard({ owner: "all" }, alex);
    const css = viewStyle(container);
    expect(css).toContain('[data-col="author"]{display:none}');
    expect(css).toContain('[data-col="views"]{display:none}');
    expect(css).toContain('th[data-col="status"]{width:12.5rem}');
  });

  it("ignores a cookie it can't read", async () => {
    data.cookies.set("kb-admin-articles-view", "v9.h-title-status");
    const { container } = await renderDashboard({ owner: "all" }, alex);
    expect(viewStyle(container)).not.toContain("display:none");
  });

  it("offers Author in the Columns menu only to administrators, and never lets Article be hidden", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, pat);
    await user.click(screen.getByRole("button", { name: "Columns" }));
    const panel = await screen.findByRole("dialog", { name: "Columns" });
    const boxes = within(panel).getAllByRole("checkbox");
    expect(boxes.map((box) => box.closest("label")?.textContent)).toEqual([
      "Article (always shown)", "Status", "First published", "Last edited", "Last reviewed", "Views (30 days)",
    ]);
    expect((boxes[0] as HTMLInputElement).disabled).toBe(true);
    expect(await axeViolations(panel)).toEqual([]);
  });

  it("has nothing to reset for an editor when only an administrator's Author width is saved", async () => {
    const user = userEvent.setup();
    data.cookies.set("kb-admin-articles-view", "v1.w-author:200");
    await renderDashboard({ owner: "all" }, pat);
    await user.click(screen.getByRole("button", { name: "Columns" }));
    const panel = await screen.findByRole("dialog", { name: "Columns" });
    expect(within(panel).getByRole("button", { name: "Reset column widths" }).getAttribute("aria-disabled")).toBe("true");
    expect(within(panel).getByRole("button", { name: "Reset to default" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("hides a column from the Columns menu at once, and keeps the sort with a note when the sorted column goes", async () => {
    const user = userEvent.setup();
    const { container } = await renderDashboard({ owner: "all", sort: "views", dir: "desc" }, alex);
    expect(screen.queryByText(/That column is hidden/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Columns" })).getByRole("checkbox", { name: "Views (30 days)" }));
    expect(viewStyle(container)).toContain('[data-col="views"]{display:none}');
    expect(screen.getByText(/Sorted by Views \(30 days\), descending\. That column is hidden\./)).toBeTruthy();
    // The rows keep the sort; the header is hidden with its column.
    expect(screen.queryByRole("columnheader", { name: /Views/ })).toBeNull();
    expect(container.querySelector('th[data-col="views"]')?.getAttribute("aria-sort")).toBe("descending");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Show Views (30 days)" }));
    expect(viewStyle(container)).not.toContain("display:none");
    expect(screen.queryByText(/That column is hidden/)).toBeNull();
  });
});

describe("the Articles dashboard's Views column", () => {
  beforeEach(() => {
    data.articles = [article("quiet"), article("busy"), article("never"), article("some")];
    data.views = new Map([
      ["busy", { total: 1234, recent: 300 }],
      ["some", { total: 40, recent: 0 }],
      ["quiet", { total: 2, recent: 1 }],
    ]);
  });

  const viewCells = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('td[data-label="Views (30 days)"]')]
    .map((cell) => cell.textContent);

  it.each([["student workers", sam], ["editors", pat], ["administrators", alex]])("shows %s each article's views, labelled for phone cards", async (_name, session) => {
    const { container } = await renderDashboard({ owner: "all" }, session);
    // "Views" in the table's header, with "30 days" on a line under it; named in full.
    const header = screen.getByRole("columnheader", { name: "Views (30 days)" });
    expect(header.textContent).toBe("Views (30 days)Views30 days");
    // The trend shows as "7 days: 300", short enough for one line in the column; screen readers
    // hear "Last 7 days: 300". The number and "days" stay together.
    expect(viewCells(container)).toEqual([
      "2Last 7\u00a0days: 1", "1,234Last 7\u00a0days: 300", "0Last 7\u00a0days: 0", "40Last 7\u00a0days: 0",
    ]);
    const trend = container.querySelector('td[data-label="Views (30 days)"] > span:last-child')!;
    expect(trend.querySelector(".sr-only")?.textContent).toBe("Last ");
    expect([...trend.childNodes].filter((node) => !(node instanceof HTMLElement && node.classList.contains("sr-only"))).map((node) => node.textContent).join(""))
      .toBe("7\u00a0days: 1");
  });

  it("sorts most viewed first, then least viewed first", async () => {
    await renderDashboard({ owner: "all" }, alex);
    const header = screen.getByRole("columnheader", { name: "Views (30 days)" });
    expect(within(header).getByRole("link").getAttribute("href")).toBe("/admin?sort=views&dir=desc");
    document.body.replaceChildren();

    await renderDashboard({ sort: "views", dir: "desc" }, alex);
    expect(screen.getByRole("columnheader", { name: "Views (30 days)" }).getAttribute("aria-sort")).toBe("descending");
    expect(rowTitles()).toEqual(["Article busy", "Article some", "Article quiet", "Article never"]);
    document.body.replaceChildren();

    await renderDashboard({ sort: "views", dir: "asc" }, alex);
    expect(rowTitles()).toEqual(["Article never", "Article quiet", "Article some", "Article busy"]);
  });

  it("offers the sort on phones too", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, pat);
    // In the Filters disclosure, with Owner and Audience, below the table layout.
    await user.click(screen.getByRole("button", { name: /^Filters\./ }));
    await user.click(screen.getByRole("button", { name: /^Sort by Last edited/ }));
    const option = await waitFor(() => screen.getByRole("menuitem", { name: /Views \(30 days\)/ }));
    expect(option.getAttribute("href")).toBe("/admin?sort=views&dir=desc");
  });

  it("says the counts aren't available when they couldn't be loaded, and still lists every article", async () => {
    data.views = null;
    const { container } = await renderDashboard({ owner: "all" }, pat);
    expect(rowTitles()).toHaveLength(4);
    expect(viewCells(container)).toEqual(Array(4).fill("Not available"));
  });

  it("has no axe violations", async () => {
    const { container } = await renderDashboard({ owner: "all" }, alex);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the Articles dashboard's Audience filter", () => {
  beforeEach(() => {
    data.articles = [
      article("for-everyone"),
      article("for-students", { audience: "students" }),
      article("for-staff", { audience: "faculty_staff" }),
    ];
  });

  it("notes a students-only or faculty and staff-only article under its title", async () => {
    const { container } = await renderDashboard({ owner: "all" }, pat);
    const details = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(details.map((text) => text.match(/Audience: (Students|Faculty and staff)/)?.[1] ?? null))
      .toEqual([null, "Students", "Faculty and staff"]);
  });

  it("lists only the articles with the chosen audience, keeping it in the search form", async () => {
    const { container } = await renderDashboard({ audience: "students" }, pat);
    expect(rowTitles()).toEqual(["Article for-students"]);
    expect(screen.getByRole("button", { name: "Audience: Students only" })).toBeTruthy();
    expect(container.querySelector<HTMLInputElement>('form[action="/admin"] input[name="audience"]')?.value).toBe("students");
  });

  it("offers each audience as a link that keeps the other filters", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all", status: "published" }, pat);
    await user.click(screen.getByRole("button", { name: "Audience: All audiences" }));
    const option = await waitFor(() => screen.getByRole("menuitemradio", { name: "Faculty and staff only" }));
    expect(option.getAttribute("href")).toBe("/admin?status=published&audience=faculty_staff");
  });

  it("checks the current choice in the Owner and Audience menus, ticked and bold", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all", audience: "students" }, pat);
    await user.click(screen.getByRole("button", { name: "Owner: All owners" }));
    const owners = await waitFor(() => screen.getByRole("menu"));
    expect(owners.getAttribute("aria-label")).toBe("Filter by owner");
    expect(within(owners).getAllByRole("menuitemradio").map((item) => [item.textContent, item.getAttribute("aria-checked")]))
      .toEqual([["All owners", "true"], ["Unassigned", "false"], ["Pat Editor", "false"]]);
    const allOwners = within(owners).getByRole("menuitemradio", { name: "All owners" });
    expect(allOwners.getAttribute("data-selected")).toBe("true");
    expect(allOwners.className).toContain("data-[selected=true]:font-semibold");
    expect(allOwners.querySelector("[data-slot=menu-item-indicator--checkmark]")?.getAttribute("aria-hidden")).toBe("true");
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Audience: Students only" }));
    await waitFor(() => expect(screen.getByRole("menu").getAttribute("aria-label")).toBe("Filter by audience"));
    const audiences = screen.getByRole("menu");
    const checked = within(audiences).getAllByRole("menuitemradio").filter((item) => item.getAttribute("aria-checked") === "true");
    expect(checked.map((item) => item.textContent)).toEqual(["Students only"]);
    // Still a link to the list with that choice.
    expect(checked[0].getAttribute("href")).toBe("/admin?audience=students");
  });

  it("ignores an unknown audience", async () => {
    await renderDashboard({ owner: "all", audience: "alumni" }, pat);
    expect(rowTitles()).toHaveLength(3);
  });

  it("says when no article has the audience, with a way to clear the filter", async () => {
    data.articles = [article("for-everyone")];
    await renderDashboard({ audience: "faculty_staff" }, pat);
    expect(screen.getByText("No articles have this audience.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Clear audience filter" }).getAttribute("href")).not.toContain("audience");
  });
});

describe("the Articles dashboard's status tabs and phone filters", () => {
  beforeEach(() => {
    data.articles = [article("for-everyone"), article("for-students", { audience: "students", published: false })];
  });

  it("marks the current status tab with aria-current=true, leaving 'page' to the admin menu's Articles link", async () => {
    await renderDashboard({ owner: "all", status: "draft" }, pat);
    const tabs = within(screen.getByRole("navigation", { name: "Publication status" })).getAllByRole("link");
    expect(tabs.map((tab) => tab.getAttribute("aria-current"))).toEqual([null, "true", null, null, null]);
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
    expect(tabs[1].textContent).toBe("DraftsDrafts1");
  });

  it("puts Owner, Audience and the sort in a Filters disclosure that counts the filters that are on", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "unassigned", audience: "students", status: "draft" }, pat);
    const trigger = screen.getByRole("button", { name: /^Filters/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain("2 active");
    expect(trigger.textContent).toContain("Owner: Unassigned, Audience: Students only, Sorted by Last edited");
    // Its heading, like the search page's Filters on phones.
    expect(trigger.closest("h2")).toBeTruthy();

    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
    expect(within(panel).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Owner: Unassigned", "Audience: Students only", "Sort by Last edited",
    ]);
    // A choice keeps the other filters, in the address.
    await user.click(within(panel).getByRole("button", { name: "Audience: Students only" }));
    const option = await waitFor(() => screen.getByRole("menuitemradio", { name: "All audiences" }));
    expect(option.getAttribute("href")).toBe("/admin?status=draft&owner=unassigned");
  });

  it("doesn't count the sort or the status as a filter, and keeps the search box out of the disclosure", async () => {
    await renderDashboard({ owner: "all", sort: "title", dir: "asc", status: "published" }, pat);
    const trigger = screen.getByRole("button", { name: /^Filters/ });
    expect(trigger.textContent).not.toContain("active");
    expect(trigger.textContent).toContain("Sorted by Article");
    expect(screen.getByRole("searchbox", { name: "Search articles" }).closest("[data-slot=disclosure-content], .disclosure__content")).toBeNull();
  });
});
