import type { ReactNode } from "react";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@heroui/react";
import { ArrowLeftIcon, ArrowsRightLeftIcon, ChartBarIcon, ClockIcon, DocumentTextIcon, MegaphoneIcon, PlusIcon, RectangleStackIcon, TrashIcon, UsersIcon } from "@heroicons/react/24/outline";
import { getAdminSession, isAdminAuthConfigured } from "@/lib/admin/auth";
import AdminBar from "./admin-bar";
import { adminStyles } from "./admin-styles";
import { AdminVersion } from "./version";

type AdminSession = NonNullable<Awaited<ReturnType<typeof getAdminSession>>>;
type EditableSection = "articles" | "topics";
// "versions" has no navigation item; the version line at the end of each page links to it.
type AdminSection = EditableSection | "content-transfer" | "users" | "search-insights" | "alerts" | "activity" | "trash" | "versions";

const sections = [
  { id: "articles", label: "Articles", href: "/admin", icon: DocumentTextIcon },
  { id: "topics", label: "Topics", href: "/admin/topics", icon: RectangleStackIcon },
  { id: "content-transfer", label: "Import / Export", href: "/admin/content-transfer", icon: ArrowsRightLeftIcon },
  { id: "users", label: "Users", href: "/admin/users", icon: UsersIcon },
  { id: "search-insights", label: "Search insights", href: "/admin/search-insights", icon: ChartBarIcon },
  { id: "alerts", label: "Service alerts", href: "/admin/alerts", icon: MegaphoneIcon },
  { id: "activity", label: "Activity", href: "/admin/activity", icon: ClockIcon },
  { id: "trash", label: "Trash", href: "/admin/trash", icon: TrashIcon },
] as const;

// Sections only administrators see. Their pages and actions check the role too.
const adminOnlySections: ReadonlySet<AdminSection> = new Set(["users", "search-insights", "alerts", "activity", "trash"]);

// The current page is a raised pill, like the selected tab in HeroUI's Tabs: its tab indicator's
// surface colour and shadow, with an edge in --kb-control-line so it stands out from the bar at 3:1
// in both themes, and heading-coloured text. Every link has a transparent border, so the current
// one is the same size. Other links get a faint tint on hover.
const menuLink = "flex items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-[0.7rem] py-1.5 text-sm font-[620] text-kb-muted not-aria-[current=page]:hover:bg-kb-hover not-aria-[current=page]:hover:text-kb-heading aria-[current=page]:border-kb-control-line aria-[current=page]:bg-segment aria-[current=page]:text-kb-heading aria-[current=page]:shadow-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-[42rem]:min-h-11 max-[42rem]:flex-none";

const heading = "m-0 text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.1] font-[740] tracking-[-0.045em] text-kb-heading";

export function AdminPage({ children }: { children: ReactNode }) {
  return (
    <main className="kb-shell flex-1 pt-7 pb-16 max-[42rem]:pt-6">
      <Suspense fallback={<p className="text-kb-muted">Loading administration…</p>}>{children}</Suspense>
    </main>
  );
}

export async function AdminGate({
  render,
  searchParams,
}: {
  render: (session: AdminSession) => ReactNode | Promise<ReactNode>;
  searchParams?: Promise<{ error?: string | string[] }>;
}) {
  // Read configuration at request time so a standalone build can get its secrets at startup.
  await connection();
  if (!isAdminAuthConfigured()) {
    return (
      <AdminSignIn
        title="Administration is unavailable"
        message="Microsoft sign-in is not configured for this site."
      />
    );
  }

  const session = await getAdminSession();
  if (session) {
    return (
      <>
        {await render(session)}
        <AdminVersion />
      </>
    );
  }

  const { error } = (await searchParams) ?? {};
  const message = error === "access-denied"
    ? "This account does not have access to manage the knowledge base."
    : error === "sign-in"
      ? "Microsoft sign-in could not be completed. Try signing in again."
      : "Sign in with your university account to manage articles and topics.";

  return <AdminSignIn title="Knowledge base administration" message={message} canSignIn />;
}

function AdminSignIn({
  title,
  message,
  canSignIn = false,
}: {
  title: string;
  message: string;
  canSignIn?: boolean;
}) {
  return (
    <section className="grid max-w-[34rem] justify-items-start gap-4 rounded-[0.875rem] border border-kb-line bg-kb-panel p-[clamp(1.25rem,4vw,2rem)] text-kb-muted">
      <h1 className={heading}>{title}</h1>
      <p>{message}</p>
      {canSignIn && <a href="/api/admin/auth/login" className={adminStyles.primaryLink}>Sign in with Microsoft</a>}
    </section>
  );
}

export function AdminHeader({
  title,
  session,
  children,
  actions,
  section = "articles",
}: {
  title: string;
  session: AdminSession;
  children?: ReactNode;
  actions?: ReactNode;
  section?: AdminSection;
}) {
  return (
    <>
      {/* Below 42rem the links are one row that scrolls sideways instead of wrapping onto several
          rows. Each end fades out while links are hidden past it, and scroll padding keeps a link
          that gets keyboard focus clear of the fade. The name and Sign out get their own row
          under it, so they never scroll out of sight. */}
      <div className="mb-[clamp(1.25rem,3vw,2rem)] flex flex-wrap items-center justify-between gap-3 rounded-xl border border-kb-line bg-kb-panel px-3 py-[0.55rem] max-[42rem]:grid max-[42rem]:grid-cols-1 max-[42rem]:gap-0 max-[42rem]:p-0">
        <AdminBar className="flex flex-wrap items-center gap-1.5 max-[42rem]:min-w-0 max-[42rem]:flex-nowrap max-[42rem]:gap-0.5 max-[42rem]:overflow-x-auto max-[42rem]:overscroll-x-contain max-[42rem]:px-2 max-[42rem]:py-1.5 max-[42rem]:scrollbar-thin max-[42rem]:scroll-px-12 max-[42rem]:[mask-image:linear-gradient(to_right,transparent,#000_var(--kb-fade-start,0px),#000_calc(100%-var(--kb-fade-end,0px)),transparent)] data-[before]:[--kb-fade-start:3rem] data-[more]:[--kb-fade-end:3rem]">
          {sections.filter(({ id }) => !adminOnlySections.has(id) || session.role === "admin").map(({ id, label, href, icon: Icon }) => (
            <Link
              key={id}
              href={href}
              prefetch={false}
              aria-current={section === id ? "page" : undefined}
              className={menuLink}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
            </Link>
          ))}
        </AdminBar>
        <div className="flex min-w-0 flex-wrap items-center gap-3 max-[42rem]:flex-nowrap max-[42rem]:justify-between max-[42rem]:border-t max-[42rem]:border-kb-line max-[42rem]:px-3 max-[42rem]:py-1">
          <div className="grid min-w-0 wrap-anywhere text-sm leading-[1.3] font-[650] text-kb-heading">
            <span>{session.displayName}</span>
            <span className="text-xs leading-[1.3] font-medium text-kb-muted">{session.role === "admin" ? "Administrator" : "Editor"}</span>
          </div>
          <form action="/api/admin/auth/logout" method="post" className="shrink-0">
            <Button type="submit" variant="secondary" size="sm" className="max-[42rem]:min-h-11">Sign out</Button>
          </form>
        </div>
      </div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="grid min-w-0 gap-[0.7rem]">
          {children}
          <h1 className={heading}>{title}</h1>
        </div>
        {actions}
      </header>
    </>
  );
}

export function AdminBackLink({ section }: { section: EditableSection | "alerts" }) {
  const { href, label } = sections.find(({ id }) => id === section) ?? sections[0];
  return (
    <Link href={href} className="inline-flex items-center justify-self-start gap-[0.35rem] text-sm font-semibold text-link hover:underline hover:underline-offset-[0.15em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" prefetch={false}>
      <ArrowLeftIcon aria-hidden="true" className="size-4 shrink-0" />
      Back to {label.toLowerCase()}
    </Link>
  );
}

export function AdminCreateLink({ section }: { section: EditableSection }) {
  const label = section === "articles" ? "New article" : "New topic";
  return (
    <Link href={`/admin/${section}/new`} className={adminStyles.primaryLink} prefetch={false}>
      <PlusIcon aria-hidden="true" />
      {label}
    </Link>
  );
}
