import { audienceFilters, type AudienceFilter } from "@/lib/article-audience";
import { browseFocus } from "./browse-styles";

/**
 * The Audience filter's label and native select, for the Search and All guides forms. The form
 * around it submits it as ?audience=, so the narrowed list has an address to share, and it needs
 * no script of its own. Choosing an option doesn't submit by itself: the form's button does, so
 * moving through the options never reloads the page under a keyboard or screen reader user.
 *
 * The select is 44px tall, with the outlined controls' edge colour (3:1 against the page in both
 * themes, tests/control-contrast.test.ts).
 */
export default function AudienceSelect({ id, value, className = "" }: { id: string; value: AudienceFilter; className?: string }) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-[650] text-kb-heading">Audience</label>
      {/* Keyed by the value, so after a filtered search or a link the select shows that filter. */}
      <select
        key={value}
        id={id}
        name="audience"
        defaultValue={value}
        className={`min-h-11 min-w-0 rounded-[0.625rem] border border-kb-control-line bg-background px-3 text-[0.9375rem] text-foreground ${browseFocus}`}
      >
        {audienceFilters.map(({ value: option, label }) => (
          <option key={option} value={option}>{label}</option>
        ))}
      </select>
    </div>
  );
}

/** The address of a list with the filter, leaving out "all", the default. */
export function withAudience(path: string, params: Record<string, string>, filter: AudienceFilter) {
  const query = new URLSearchParams(params);
  if (filter !== "all") query.set("audience", filter);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}
