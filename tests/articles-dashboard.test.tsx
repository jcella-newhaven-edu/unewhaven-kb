import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminArticleSummary } from "@/lib/admin/articles";
import type { AdminSession } from "@/lib/admin/auth";
import { axeViolations } from "./axe";

// The Articles dashboard, rendered with its data mocked: AdminGate's render callback is called
// directly with a session, since jsdom can't render async server components.

const data = vi.hoisted(() => ({ articles: [] as AdminArticleSummary[] }));

vi.mock("@/lib/admin/articles", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/articles")>(),
  listAdminArticles: async () => data.articles,
}));
vi.mock("@/lib/data/article-feedback", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/article-feedback")>(),
  listArticleFeedback: async () => ({ articles: [], leastHelpful: [] }),
}));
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

  it.each([["student workers", sam], ["editors", pat], ["administrators", alex]])("is offered to %s on every row", async (_name, session) => {
    await renderDashboard({ owner: "all" }, session);
    expect(screen.getAllByRole("button", { name: /^Duplicate / }).map((button) => button.getAttribute("aria-label")))
      .toEqual(["Duplicate Article live", "Duplicate Article drafted"]);
  });

  it("copies the working draft when there is one, naming the copy after its title", async () => {
    const user = userEvent.setup();
    await renderDashboard({ owner: "all" }, sam);

    await user.click(screen.getByRole("button", { name: "Duplicate Article drafted" }));
    const dialog = await waitFor(() => screen.getByRole("alertdialog", { name: "Duplicate this article?" }));
    expect(dialog.textContent).toContain("This copies the working draft of Article drafted into a new private draft called Drafted title (copy)");
    expect((dialog.querySelector("input[name=draftToken]") as HTMLInputElement).value).toBe("2026-12-02T15:00:00.000000Z");
    expect(await axeViolations(dialog)).toEqual([]);
  });
});
