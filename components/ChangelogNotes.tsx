import type { ReactNode } from "react";
import { Link } from "@heroui/react";
import { changelogHref } from "@/lib/build-label";
import type { ChangelogGroup, ChangelogItem, Inline } from "@/lib/changelog";

// Renders CHANGELOG.md entries, parsed by lib/changelog.ts, as React elements. Works in server
// and client components. Links go through HeroUI's Link, so internal ones use the app router;
// relative links other than /paths go to the repository (changelogHref).

export const linkClass =
  "rounded-sm font-medium text-link no-underline hover:underline hover:underline-offset-[0.15em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function InlineText({ nodes }: { nodes: Inline[] }): ReactNode {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "code":
        return <code key={index} className="rounded bg-kb-panel px-1 py-px font-mono text-[0.9em] text-kb-heading">{node.text}</code>;
      case "strong":
        return <strong key={index} className="font-semibold text-kb-heading"><InlineText nodes={node.children} /></strong>;
      case "emphasis":
        return <em key={index}><InlineText nodes={node.children} /></em>;
      case "link":
        return <Link key={index} href={changelogHref(node.href)} className={linkClass}><InlineText nodes={node.children} /></Link>;
    }
  });
}

function Items({ items }: { items: ChangelogItem[] }) {
  return (
    <ul className="grid list-disc gap-1.5 ps-5 marker:text-kb-muted">
      {items.map((item, index) => (
        <li key={index} className="ps-0.5">
          <InlineText nodes={item.content} />
          {item.children.length > 0 && <div className="mt-1.5"><Items items={item.children} /></div>}
        </li>
      ))}
    </ul>
  );
}

export function ChangelogGroups({ groups, headingLevel }: { groups: ChangelogGroup[]; headingLevel: 3 | 4 }) {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  return (
    <div className="grid gap-4 text-sm leading-relaxed text-foreground">
      {groups.map((group) => (
        <section key={group.title} className="grid gap-1.5">
          <Heading className="m-0 text-[0.8125rem] font-semibold tracking-wide text-kb-muted uppercase">{group.title}</Heading>
          <Items items={group.items} />
        </section>
      ))}
    </div>
  );
}
