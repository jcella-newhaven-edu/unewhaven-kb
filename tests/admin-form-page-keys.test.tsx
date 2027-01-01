import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import GroupForm from "@/app/admin/getting-started/group-form";
import SynonymForm from "@/app/admin/search-synonyms/synonym-form";

// Next.js keeps a page it has shown mounted, and shows it again for the same route whatever its
// query, so a form that starts from ?term=, ?title= or ?add= is keyed by it: another value starts
// the form again instead of showing the last one's. The pages are rendered through a stand-in for
// the admin gate, as an administrator.

vi.mock("@/app/admin/shell", () => ({
  AdminPage: ({ children }: { children: ReactNode }) => children,
  AdminGate: () => null,
  AdminHeader: () => null,
  AdminBackLink: () => null,
  adminDetailsMetadata: vi.fn(),
}));
vi.mock("@/lib/data/search-synonyms", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search-synonyms")>(),
  listSynonymGroups: vi.fn(async () => []),
  getSynonymGroup: vi.fn(async (id: string) => ({ id, updatedToken: "1", terms: ["wifi", "wireless"] })),
}));
vi.mock("@/lib/admin/articles", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/articles")>(),
  listRelatedGuideOptions: vi.fn(async () => []),
}));

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;

/** Renders the page's gated content and returns the key of its element of the given type. */
async function formKey(page: ReactElement, type: unknown) {
  const gate = (page.props as { children: ReactElement<{ render: (session: typeof admin) => Promise<ReactNode> }> }).children;
  const content = await gate.props.render(admin);
  const keys: (string | null)[] = [];
  (function walk(node: ReactNode) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (isValidElement(node)) {
      if (node.type === type) keys.push(node.key);
      walk((node.props as { children?: ReactNode }).children);
    }
  })(content);
  expect(keys).toHaveLength(1);
  return keys[0];
}

describe("a form page that starts from its query", () => {
  it("keys a new synonym group by its ?term=", async () => {
    const { default: NewSynonymGroup } = await import("@/app/admin/search-synonyms/new/page");
    const page = (term?: string) => NewSynonymGroup({ searchParams: Promise.resolve({ term }) });
    const keys = [await formKey(page("wifi"), SynonymForm), await formKey(page("vpn"), SynonymForm), await formKey(page(), SynonymForm)];
    expect(new Set(keys).size).toBe(3);
  });

  it("keys a new getting started group by its ?title=", async () => {
    const { default: NewGettingStartedGroup } = await import("@/app/admin/getting-started/new/page");
    const page = (title?: string) => NewGettingStartedGroup({ searchParams: Promise.resolve({ title }) });
    const keys = [await formKey(page("Students"), GroupForm), await formKey(page("Guests"), GroupForm), await formKey(page(), GroupForm)];
    expect(new Set(keys).size).toBe(3);
  });

  it("keys a synonym group's edit form by its ?add=", async () => {
    const { default: EditSynonymGroup } = await import("@/app/admin/search-synonyms/[id]/page");
    const page = (add?: string) => EditSynonymGroup({ params: Promise.resolve({ id: "4" }), searchParams: Promise.resolve({ add }) });
    const keys = [await formKey(page("wlan"), SynonymForm), await formKey(page("wi-fi"), SynonymForm), await formKey(page(), SynonymForm)];
    expect(new Set(keys).size).toBe(3);
  });
});
