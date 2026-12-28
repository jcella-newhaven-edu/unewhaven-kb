import type { Metadata } from "next";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import SupportContacts from "@/components/SupportContacts";
import { browseStyles as styles } from "../browse-styles";
import { IT_SUPPORT_URL, KACE_PORTAL_URL } from "@/lib/site-links";
import { shortDate } from "@/lib/date-format";
import { LAST_REVIEWED, reviewDate } from "./last-reviewed";

export const metadata: Metadata = {
  title: "Accessibility",
  description: "How the IT Knowledge Base supports accessibility and how to report a barrier.",
};

// A static page: no database. The review date is set in ./last-reviewed.ts. It is a calendar day
// with no time, so it uses the site's date format in UTC, as review due dates do: "2026-12-23"
// reads "Dec 23, 2026" whatever the server's or the reader's time zone.
function LastReviewed({ day }: { day: string | null }) {
  const date = reviewDate(day);
  if (!day || !date) return null;
  return (
    <p className="mt-9 text-sm">
      Last reviewed <time dateTime={day}>{shortDate.format(date)}</time>.
    </p>
  );
}

const sectionHeading = "mt-9 text-2xl leading-tight font-extrabold tracking-[-0.045em] text-kb-heading";
const paragraph = "mt-3 max-w-[72ch]";
const list = "mt-3 max-w-[72ch] list-disc space-y-1.5 ps-6";
const link = "rounded-sm font-bold text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export default function AccessibilityPage() {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>Accessibility</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>Accessibility</h1>
      <p className={styles.intro}>
        We want everyone to be able to use the IT Knowledge Base, including people who use a screen reader,
        a keyboard, magnification or voice control.
      </p>

      <div className="text-base leading-relaxed text-foreground">
        <section aria-labelledby="commitment-heading">
          <h2 id="commitment-heading" className={sectionHeading}>Our goal</h2>
          <p className={paragraph}>
            We aim to meet the{" "}
            <a href="https://www.w3.org/TR/WCAG22/" className={link}>Web Content Accessibility Guidelines (WCAG) 2.2</a>{" "}
            at Level AA. To work toward that, the knowledge base:
          </p>
          <ul className={list}>
            <li>can be used with a keyboard alone, with a visible focus indicator and a link to skip to the content;</li>
            <li>uses headings, landmarks and labels that screen readers can announce;</li>
            <li>requires a text description for every image in an article;</li>
            <li>offers light and dark themes;</li>
            <li>runs automated accessibility checks on its pages’ building blocks whenever the site changes.</li>
          </ul>
        </section>

        <section aria-labelledby="limitations-heading">
          <h2 id="limitations-heading" className={sectionHeading}>Known limitations</h2>
          <ul className={list}>
            <li>
              Image descriptions are written by the staff who write each article, so their quality can vary.
              Tell us if a description is missing or doesn’t help.
            </li>
            <li>The page may move slightly while images in an article load.</li>
            <li>
              Articles link to other University sites and to services run by other companies. This statement covers only
              the knowledge base.
            </li>
          </ul>
        </section>

        <section aria-labelledby="report-heading">
          <h2 id="report-heading" className={sectionHeading}>Report a barrier</h2>
          <p className={paragraph}>
            If something on this site is hard to use or doesn’t work with the technology you use, please let us know.{" "}
            <a href={KACE_PORTAL_URL} className={link}>Submit a ticket</a>, or call or email the team that supports you:
          </p>
          <SupportContacts headingLevel={3} className="mt-4 max-w-[72ch]" />
          <p className={paragraph}>
            The IT department’s support page lists <a href={IT_SUPPORT_URL} className={link}>all IT support contacts</a>.
          </p>
          <p className={paragraph}>
            It helps to include the address of the page, what you were trying to do, and the browser and any assistive
            technology you use. If you need the information on a page in another format, say so in your ticket.
          </p>
        </section>

        <LastReviewed day={LAST_REVIEWED} />
      </div>
    </main>
  );
}
