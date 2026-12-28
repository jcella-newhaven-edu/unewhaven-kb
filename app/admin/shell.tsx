import type { ReactNode } from "react";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@heroui/react";
import { ArrowLeftIcon, PlusIcon } from "@heroicons/react/24/outline";
import { getAdminSession, isAdminAuthConfigured } from "@/lib/admin/auth";
import { roleLabel } from "@/lib/admin/roles";
import { AdminMenu } from "./admin-menu";
import { navItems, sectionLabel, visibleNavGroups, type AdminSection, type EditableSection, type NavSection } from "./admin-nav";
import { adminStyles } from "./admin-styles";
import { AdminVersion } from "./version";

type AdminSession = NonNullable<Awaited<ReturnType<typeof getAdminSession>>>;

// A menu link. The current page is marked by a shaded background and a bold label only, never an
// edge bar or a line. Inside the phone menu's panel, which is already shaded, its shade is a step
// darker. Only the other links get the hover tint, so a hovered link can't look current. The focus
// outline is drawn inside the link, so the menu's scrolling column doesn't clip it. 44px tall in the
// phone menu and on touch screens.
const menuLink = "flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-kb-muted not-aria-[current=page]:hover:bg-kb-hover not-aria-[current=page]:hover:text-kb-heading aria-[current=page]:bg-kb-highlight aria-[current=page]:font-bold aria-[current=page]:text-kb-heading max-[64rem]:min-h-11 pointer-coarse:min-h-11 max-[64rem]:aria-[current=page]:bg-kb-line focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const heading = "m-0 text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.1] font-[740] tracking-[-0.045em] text-kb-heading";

/**
 * An admin page's frame. data-admin-page widens the site's frame from 64rem (globals.css), for the
 * admin menu's column. It's outside the Suspense boundary, in the page's static shell, so the site
 * header and footer have their admin width from the first paint instead of moving when the page
 * streams in. The sign-in card and the loading message are in the wider frame too.
 */
export function AdminPage({ children }: { children: ReactNode }) {
  return (
    <main data-admin-page="" className="kb-shell flex-1 pt-7 pb-16 max-[42rem]:pt-6">
      <Suspense fallback={<p className="text-kb-muted">Loading administration…</p>}>{children}</Suspense>
    </main>
  );
}

export async function AdminGate({
  section,
  render,
  searchParams,
}: {
  /** The page's place in the admin menu, which marks it as the current page. */
  section: AdminSection;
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
    const page = await render(session);
    return (
      <AdminFrame session={session} section={section}>
        {page}
        <AdminVersion />
      </AdminFrame>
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
  // Centered on the page: a sign-in screen has one thing to do, and a narrow card on the left
  // of a wide page read as unfinished. The text stays left-aligned, which reads better.
  return (
    <section className="mx-auto mt-[clamp(0rem,6vh,3rem)] grid w-full max-w-[34rem] justify-items-start gap-4 rounded-[0.875rem] border border-kb-line bg-kb-panel p-[clamp(1.25rem,4vw,2rem)] text-kb-muted">
      <h1 className={heading}>{title}</h1>
      <p>{message}</p>
      {canSignIn && <a href="/api/admin/auth/login" className={adminStyles.primaryLink}>Sign in with Microsoft</a>}
    </section>
  );
}

/**
 * A signed-in admin page: the grouped admin menu and the page. From 64rem the menu is a column on
 * the left and the page fills the rest; globals.css widens the site's frame on admin pages
 * (AdminPage) so the page keeps its room. Narrower than that the menu is a Menu button above the page. The
 * signed-out sign-in card has no menu.
 */
export function AdminFrame({ session, section, children }: { session: AdminSession; section: AdminSection; children: ReactNode }) {
  const current = section in navItems ? navItems[section as NavSection] : null;
  const CurrentIcon = current?.icon;
  return (
    <div data-admin-frame="" className="min-[64rem]:grid min-[64rem]:grid-cols-[14rem_minmax(0,1fr)] min-[64rem]:gap-x-10">
      <AdminMenu
        current={
          <>
            {CurrentIcon && <CurrentIcon aria-hidden="true" className="size-[1.125rem] shrink-0" />}
            <span className="truncate"><span className="sr-only">, current page: </span>{sectionLabel(section)}</span>
          </>
        }
      >
        <nav aria-label="Administration" className="grid gap-5">
          {visibleNavGroups(session.role).map(({ label, items }) => {
            const labelId = `admin-menu-${label.toLowerCase()}`;
            return (
              <div key={label} className="grid gap-1">
                <span id={labelId} className="px-3 text-xs font-semibold tracking-[0.06em] text-kb-muted uppercase">{label}</span>
                <ul aria-labelledby={labelId} className="grid gap-0.5">
                  {items.map(({ id, label: itemLabel, href, icon: Icon }) => (
                    <li key={id}>
                      <Link href={href} prefetch={false} aria-current={id === section ? "page" : undefined} className={menuLink}>
                        <Icon aria-hidden="true" className="size-5 shrink-0" />
                        {itemLabel}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="mx-1.5 flex min-w-0 items-center justify-between gap-3 border-t border-kb-line px-1.5 pt-3 min-[64rem]:mx-3 min-[64rem]:px-0 min-[64rem]:pt-4">
          <div className="grid min-w-0 wrap-anywhere text-sm leading-[1.3] font-[650] text-kb-heading">
            <span>{session.displayName}</span>
            <span className="text-xs leading-[1.3] font-medium text-kb-muted">{roleLabel(session.role)}</span>
          </div>
          <form action="/api/admin/auth/logout" method="post" className="shrink-0">
            <Button type="submit" variant="secondary" size="sm" className="max-[64rem]:min-h-11 pointer-coarse:min-h-11">Sign out</Button>
          </form>
        </div>
      </AdminMenu>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The page's title, with an optional back link above it and actions beside it. */
export function AdminHeader({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="grid min-w-0 gap-[0.7rem]">
        {children}
        <h1 className={heading}>{title}</h1>
      </div>
      {actions}
    </header>
  );
}

export function AdminBackLink({ section }: { section: EditableSection | "getting-started" | "alerts" | "search-synonyms" }) {
  const { href, label } = navItems[section];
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
