// The admin menu's pages, how they're grouped, and which roles see each. Shared by the server
// shell and its tests, so it must stay free of server-only imports.
import type { ComponentType, SVGProps } from "react";
import {
  ArrowsRightLeftIcon, ChartBarIcon, ClockIcon, DocumentTextIcon, MapIcon, MegaphoneIcon, RectangleStackIcon, TagIcon,
  TrashIcon, UsersIcon,
} from "@heroicons/react/24/outline";
import { canPublish, type AdminRole } from "@/lib/admin/roles";

export type NavSection = "articles" | "topics" | "getting-started" | "content-transfer" | "users" | "search-insights" | "search-synonyms" | "alerts" | "activity" | "trash";
// "versions" has no menu item; the version line at the end of the menu links to it.
export type AdminSection = NavSection | "versions";

export type NavItem = {
  id: NavSection;
  label: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
};

export const navItems: Record<NavSection, NavItem> = {
  articles: { id: "articles", label: "Articles", href: "/admin", icon: DocumentTextIcon },
  topics: { id: "topics", label: "Topics", href: "/admin/topics", icon: RectangleStackIcon },
  "getting-started": { id: "getting-started", label: "Getting started", href: "/admin/getting-started", icon: MapIcon },
  trash: { id: "trash", label: "Trash", href: "/admin/trash", icon: TrashIcon },
  "search-insights": { id: "search-insights", label: "Search insights", href: "/admin/search-insights", icon: ChartBarIcon },
  "search-synonyms": { id: "search-synonyms", label: "Search synonyms", href: "/admin/search-synonyms", icon: TagIcon },
  alerts: { id: "alerts", label: "Service alerts", href: "/admin/alerts", icon: MegaphoneIcon },
  users: { id: "users", label: "Users", href: "/admin/users", icon: UsersIcon },
  activity: { id: "activity", label: "Activity", href: "/admin/activity", icon: ClockIcon },
  "content-transfer": { id: "content-transfer", label: "Import / Export", href: "/admin/content-transfer", icon: ArrowsRightLeftIcon },
};

/** The menu's groups, in order, each with its pages in order. */
export const navGroups: readonly { label: string; ids: readonly NavSection[] }[] = [
  { label: "Content", ids: ["articles", "topics", "getting-started", "trash"] },
  { label: "Search", ids: ["search-insights", "search-synonyms"] },
  { label: "Site", ids: ["alerts"] },
  { label: "Administration", ids: ["users", "activity", "content-transfer"] },
];

/** What the phone menu's button names as the current page on a page with no menu item. */
const pageLabels: Record<Exclude<AdminSection, NavSection>, string> = {
  versions: "Version history",
};

export function sectionLabel(section: AdminSection) {
  return section in navItems ? navItems[section as NavSection].label : pageLabels[section as keyof typeof pageLabels];
}

// Sections only administrators see. Their pages and actions check the role too.
const adminOnlySections: ReadonlySet<AdminSection> = new Set([
  "content-transfer", "users", "search-insights", "search-synonyms", "alerts", "activity", "trash",
]);
// Sections student workers don't see: they choose topics in the editor but don't manage them, and
// don't manage the Getting started page.
const publisherSections: ReadonlySet<AdminSection> = new Set(["topics", "getting-started"]);

export function showsSection(id: AdminSection, role: AdminRole) {
  if (adminOnlySections.has(id)) return role === "admin";
  return !publisherSections.has(id) || canPublish(role);
}

function isAdminSection(value: string): value is AdminSection {
  return Object.hasOwn(navItems, value) || Object.hasOwn(pageLabels, value);
}

// A page someone's role can't open sends them to Articles with ?denied= naming it, and Articles
// says so. "page" is for a data check that doesn't know its page (requireAdminPage); AdminGate
// refuses first, so only a page whose section allows more than its data would reach it.
export type DeniedPage = AdminSection | "page";

/** Where a page someone's role can't open sends them: Articles, with a notice naming the page. */
export function deniedHref(page: DeniedPage) {
  return `/admin?denied=${page}`;
}

/**
 * The Articles notice for ?denied=, such as "You don’t have access to Users.", or undefined. Only a
 * known section's own label is shown, never text from the address, and only when `role` really
 * can't open that section, so a link with ?denied=users doesn't tell an administrator they can't.
 */
export function deniedNotice(value: string | string[] | undefined, role: AdminRole) {
  if (value === "page") return "You don’t have access to that page.";
  if (typeof value !== "string" || !isAdminSection(value) || showsSection(value, role)) return undefined;
  return `You don’t have access to ${sectionLabel(value)}.`;
}

/** The groups a role sees, each with only the pages it may open. Groups left empty are dropped. */
export function visibleNavGroups(role: AdminRole) {
  return navGroups
    .map(({ label, ids }) => ({ label, items: ids.filter((id) => showsSection(id, role)).map((id) => navItems[id]) }))
    .filter(({ items }) => items.length > 0);
}
