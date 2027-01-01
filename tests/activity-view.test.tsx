import { act, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityView } from "@/app/admin/activity/activity-view";
import { parseActivityFilters } from "@/lib/audit-events";
import type { ActivityEvent } from "@/lib/data/audit-log";
import { axeViolations } from "./axe";

function event(overrides: Partial<ActivityEvent>): ActivityEvent {
  return {
    id: "1",
    occurredAt: new Date("2026-12-24T15:00:00Z"),
    lastOccurredAt: null,
    repeatCount: 1,
    actorId: "7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1",
    actorName: "Pat Admin",
    actorRole: "admin",
    action: "article.published",
    entityType: "article",
    entityId: "vpn",
    entityLabel: "VPN setup",
    details: { changed: [] },
    href: "/admin/articles/vpn",
    articleSlug: "vpn",
    ...overrides,
  };
}

const events = [
  event({}),
  event({
    id: "2",
    action: "article.draft_saved",
    actorId: "2b8f2a52-4d9b-4f39-8f5e-6f3bb0f0b0a2",
    actorName: "Sam Student",
    actorRole: "editor",
    repeatCount: 4,
    lastOccurredAt: new Date("2026-12-24T15:25:00Z"),
    details: { changed: ["content"] },
  }),
  event({ id: "3", action: "article.purged", actorId: null, actorName: "Former Editor", actorRole: "editor", entityLabel: "Old page", entityId: "old", href: null, articleSlug: null, details: { wasPublished: false } }),
  event({ id: "4", action: "image.cleanup", actorId: null, actorName: null, actorRole: null, entityType: "image", entityId: null, entityLabel: null, href: null, articleSlug: null, details: { removed: 3 } }),
];

const people = [{ id: "7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1", name: "Pat Admin" }];

describe("ActivityView", () => {
  it("lists events newest first with when, who and what, in an accessible table", async () => {
    const { container } = render(<ActivityView filters={parseActivityFilters({})} events={events} hasMore={false} people={people} />);

    const table = screen.getByRole("table", { name: "Activity, newest first, page 1" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["When", "Who", "What"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);

    const [published, saved, deleted, cleanup] = rows;
    expect(within(published).getByRole("rowheader")?.textContent).toContain("Published “VPN setup”");
    const when = published.querySelector("time")!;
    expect(when.textContent).toBe("Dec 24, 2026, 10:00 AM EST");
    expect(when.getAttribute("datetime")).toBe("2026-12-24T15:00:00.000Z");
    expect(within(published).getByRole("link", { name: "Open article: VPN setup" }).getAttribute("href")).toBe("/admin/articles/vpn");
    expect(within(published).getByRole("link", { name: "Only this article: VPN setup" }).getAttribute("href")).toBe("/admin/activity?article=vpn");
    expect(published.querySelector('[data-label="Who"]')?.textContent).toContain("Pat AdminAdministrator");

    expect(within(saved).getByRole("rowheader")?.textContent).toContain("Saved draft “VPN setup” (4 saves)");
    expect(saved?.textContent).toContain("Last save Dec 24, 2026, 10:25 AM EST");
    expect(saved.querySelector('[data-label="Who"]')?.textContent).toContain("Sam StudentEditor");

    expect(deleted.querySelector('[data-label="Who"]')?.textContent).toContain("Former EditorEditor(account removed)");
    expect(within(deleted).queryByRole("link")).toBeNull();

    expect(cleanup.querySelector('[data-label="Who"]')?.textContent).toMatch(/^System/);
    expect(within(cleanup).getByRole("rowheader")?.textContent).toContain("Removed 3 unused images");

    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers labelled filters in a GET form that keep the current values", async () => {
    const filters = parseActivityFilters({ actor: "system", action: "article.published", article: "vpn", from: "2026-12-01", to: "2026-12-24", topic: "it" });
    const { container } = render(<ActivityView filters={filters} events={[]} hasMore={false} people={people} />);

    const form = screen.getByRole("form", { name: "Filter activity" });
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/admin/activity");
    expect((screen.getByLabelText("Person") as HTMLInputElement | null)?.value).toBe("system");
    expect((screen.getByLabelText("Action") as HTMLInputElement | null)?.value).toBe("article.published");
    expect((screen.getByLabelText("Article URL slug") as HTMLInputElement | null)?.value).toBe("vpn");
    expect((screen.getByLabelText("From") as HTMLInputElement | null)?.value).toBe("2026-12-01");
    expect((screen.getByLabelText("To") as HTMLInputElement | null)?.value).toBe("2026-12-24");
    expect((container.querySelector('input[type="hidden"][name="topic"]') as HTMLInputElement | null)?.value).toBe("it");
    expect(screen.getByRole("status")?.textContent).toContain("Showing activity for topic “it”.");
    expect(screen.getByText("No activity matches these filters.")).toBeTruthy();

    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the new filters in every field after a link changes them without reloading the page", () => {
    const filters = parseActivityFilters({ actor: "system", action: "article.published", from: "2026-12-01" });
    const { rerender } = render(<ActivityView filters={filters} events={events} hasMore={false} people={people} />);
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;
    expect([value("Person"), value("Action"), value("From")]).toEqual(["system", "article.published", "2026-12-01"]);

    // Clear filters: a client-side link, so the same page component gets the new filters. A keyboard
    // user who followed it keeps focus on it.
    const clear = screen.getByRole("link", { name: "Clear filters" });
    act(() => clear.focus());
    rerender(<ActivityView filters={parseActivityFilters({})} events={events} hasMore={false} people={people} />);
    expect([value("Person"), value("Action"), value("From")]).toEqual(["", "", ""]);
    expect(document.activeElement).toBe(clear);

    // Only this article keeps the other filters and adds the article.
    rerender(<ActivityView filters={parseActivityFilters({ actor: people[0].id })} events={events} hasMore={false} people={people} />);
    rerender(<ActivityView filters={parseActivityFilters({ actor: people[0].id, article: "vpn" })} events={events} hasMore={false} people={people} />);
    expect([value("Person"), value("Action"), value("Article URL slug")]).toEqual([people[0].id, "", "vpn"]);
  });

  it("says when the article URL slug isn't valid, keeps what was typed and shows all activity", async () => {
    const filters = parseActivityFilters({ article: "help/vpn" });
    const { container, rerender } = render(<ActivityView filters={filters} events={events} hasMore={false} people={people} />);

    expect(screen.getByRole("status").textContent).toBe("That article URL slug isn’t valid, so showing all activity.");
    expect((screen.getByLabelText("Article URL slug") as HTMLInputElement).value).toBe("help/vpn");
    expect(within(screen.getByRole("table", { name: "Activity, newest first, page 1" })).getAllByRole("row")).toHaveLength(5);
    expect(await axeViolations(container)).toEqual([]);

    rerender(<ActivityView filters={parseActivityFilters({ article: "vpn" })} events={events} hasMore={false} people={people} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("links to newer and older pages, keeping the filters, and says when the last page is reached", () => {
    const filters = parseActivityFilters({ actor: "system", page: "2" });
    const { rerender } = render(<ActivityView filters={filters} events={[event({})]} hasMore people={people} />);
    const pages = screen.getByRole("navigation", { name: "Activity pages" });
    expect(within(pages).getByRole("link", { name: "Newer activity" }).getAttribute("href")).toBe("/admin/activity?actor=system");
    expect(within(pages).getByRole("link", { name: "Older activity" }).getAttribute("href")).toBe("/admin/activity?actor=system&page=3");

    rerender(<ActivityView filters={parseActivityFilters({ page: "100" })} events={[event({})]} hasMore people={people} />);
    expect(screen.queryByRole("link", { name: "Older activity" })).toBeNull();
    expect(screen.getByText(/This is the last page shown/)).toBeTruthy();
  });

  it("says when nothing has been recorded", () => {
    render(<ActivityView filters={parseActivityFilters({})} events={[]} hasMore={false} people={[]} />);
    expect(screen.getByText("No activity has been recorded yet.")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Activity pages" })).toBeNull();
  });
});
