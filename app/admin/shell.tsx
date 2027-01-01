import type { ReactNode } from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeftIcon, PlusIcon } from "@heroicons/react/20/solid";
import { getAdminSession, isAdminAuthConfigured, type AdminSession } from "@/lib/admin/auth";
import { AdminMenu } from "./admin-menu";
import { readAdminMenuCollapsed } from "./admin-menu-server";
import { deniedHref, navItems, showsSection, type AdminSection, type NavSection } from "./admin-nav";
import { adminStyles } from "./admin-styles";
import { AdminVersion } from "./version";

/**
 * An admin page's frame. data-admin-page widens the site's frame from 64rem (globals.css), for the
 * admin menu's column. It's outside the Suspense boundary, in the page's static shell, so the site
 * header and footer have their admin width from the first paint instead of moving when the page
 * streams in. The sign-in card and the loading message are in the wider frame too.
 */
export function AdminPage({ children }: { children: ReactNode }) {
  return (
    <main data-admin-page="" className="kb-shell flex-1 pt-7 pb-16 max-sm:pt-6">
      <Suspense fallback={<p className="text-kb-muted">Loading administration…</p>}>{children}</Suspense>
    </main>
  );
}

export async function AdminGate({
  section,
  render,
  searchParams,
}: {
  /**
   * The page's place in the admin menu, which marks it as the current page. A role that can't
   * open the section (showsSection) is sent to Articles with a notice naming it.
   */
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
    // Before the page loads anything: a shared or old link is the only way here, since the menu
    // doesn't offer the page.
    if (!showsSection(section, session.role)) redirect(deniedHref(section));
    const [page, menuCollapsed] = await Promise.all([render(session), readAdminMenuCollapsed()]);
    return (
      <AdminFrame session={session} section={section} menuCollapsed={menuCollapsed}>
        {page}
      </AdminFrame>
    );
  }

  const { error } = (await searchParams) ?? {};
  const message = error === "access-denied"
    ? "This account does not have access to manage the knowledge base."
    : error === "sign-in"
      ? "Microsoft sign-in could not be completed. Try signing in again."
      : "Sign in with your University account to manage articles and topics.";

  return <AdminSignIn title="Knowledge base administration" message={message} canSignIn />;
}

/** app/not-found.tsx's title, which a details page's tab has when its record is missing. */
const notFoundTitle = "Page not found";

/**
 * The metadata for an admin details page, such as a user or an alert: `title`, or the not-found
 * page's title when `find` returns nothing. The page calls notFound() inside AdminGate, after its
 * response has started, so the not-found page's title never replaces the page's, and the status
 * stays 200; this looks the record up for the metadata too, with the page's loader. A visitor
 * who isn't signed in, or whose role can't open `section`, gets `title` with nothing looked up,
 * since AdminGate shows them the sign-in card or sends them away. So does a lookup that fails:
 * the page reports that itself. Without `title` the admin area's own title stays.
 */
export async function adminDetailsMetadata(
  section: AdminSection,
  title: string | undefined,
  find: () => Promise<unknown>,
): Promise<Metadata> {
  const found: Metadata = title ? { title } : {};
  try {
    const session = await getAdminSession();
    if (!session || !showsSection(section, session.role)) return found;
    return (await find()) ? found : { title: notFoundTitle };
  } catch (error) {
    unstable_rethrow(error);
    return found;
  }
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
    <section className={`mx-auto sm:mt-12 ${adminStyles.messageCard}`}>
      <h1 className={adminStyles.pageTitle}>{title}</h1>
      <p>{message}</p>
      {canSignIn && <a href="/api/admin/auth/login" className={adminStyles.primaryLink}>Sign in with Microsoft</a>}
    </section>
  );
}

/**
 * A signed-in admin page: the grouped admin menu, with the version line at its end, and the page
 * (AdminMenu draws both). From 64rem the menu is a column on the left, which can be collapsed to its
 * icons, and the page fills the rest; globals.css widens the site's frame on admin pages
 * (AdminPage) so the page keeps its room.
 * Narrower than that the menu is a Menu button above the page. The signed-out sign-in card has no
 * menu. `menuCollapsed` is the browser's choice from its cookie, read by AdminGate.
 */
export function AdminFrame({
  session,
  section,
  menuCollapsed = false,
  children,
}: {
  session: AdminSession;
  section: AdminSection;
  menuCollapsed?: boolean;
  children: ReactNode;
}) {
  return (
    <AdminMenu
      role={session.role}
      section={section}
      displayName={session.displayName}
      initialCollapsed={menuCollapsed}
      version={<AdminVersion />}
    >
      {children}
    </AdminMenu>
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
      <div className="grid min-w-0 gap-3">
        {children}
        <h1 className={adminStyles.pageTitle}>{title}</h1>
      </div>
      {actions}
    </header>
  );
}

export function AdminBackLink({ section }: { section: NavSection }) {
  const { href, label } = navItems[section];
  return (
    <Link href={href} className="inline-flex items-center justify-self-start gap-1.5 text-sm font-semibold text-link hover:underline hover:underline-offset-2 touch:min-h-11 kb-focus" prefetch={false}>
      <ArrowLeftIcon aria-hidden="true" className="size-4 shrink-0" />
      Back to {label.toLowerCase()}
    </Link>
  );
}

/** A list page's "New …" link, beside its title: articles, topics, alerts, synonym groups and getting started groups. */
export function AdminCreateLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={adminStyles.primaryLink} prefetch={false}>
      <PlusIcon aria-hidden="true" />
      {label}
    </Link>
  );
}
