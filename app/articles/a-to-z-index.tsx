import { ArrowUpIcon } from "@heroicons/react/24/outline";
import { browseFocus, browseStyles } from "../browse-styles";
import GuideColumns from "../guide-columns";
import { guideCount } from "@/lib/browse-links";
import { DIGITS, LETTERS, OTHER, letterId, type LetterGroup } from "./a-to-z";

const LETTERS_ID = "letters";

/** What screen readers say for the two groups whose visible label is a symbol. */
const spokenLabel: Record<string, string> = { [DIGITS]: "0 to 9", [OTHER]: "# (other characters)" };

function LetterLabel({ letter }: { letter: string }) {
  const spoken = spokenLabel[letter];
  if (!spoken) return letter;
  return (
    <>
      <span aria-hidden="true">{letter}</span>
      <span className="sr-only">{spoken}</span>
    </>
  );
}

// Each target is 44px on phones and touch screens of any size, 36px elsewhere.
const tile = "grid size-9 place-items-center rounded-md text-[0.9375rem] leading-none max-[49.375rem]:size-11 pointer-coarse:size-11";

/**
 * The All guides page body: a bar of letters that jump to their part of the page, then every guide
 * title under its letter (H2), in up to three columns that read down. The bar doesn't stick: on
 * phones it wraps to several rows, which would cover much of the screen. Each letter instead
 * ends its heading row with a link back to the bar. `filtered` says the Audience filter narrowed
 * the list, for the message when it leaves nothing.
 */
export default function AToZIndex({ groups, filtered = false }: { groups: LetterGroup[]; filtered?: boolean }) {
  if (groups.length === 0) {
    return <p className={browseStyles.status}>{filtered ? "No guides for this audience yet." : "No guides published yet."}</p>;
  }

  const present = new Set(groups.map((group) => group.letter));
  // 0–9 and # only when some title needs them; every letter from A to Z always, so the bar's shape never changes.
  const bar = [...(present.has(DIGITS) ? [DIGITS] : []), ...LETTERS, ...(present.has(OTHER) ? [OTHER] : [])];

  return (
    <>
      <nav id={LETTERS_ID} aria-label="Letters" className="mt-7 max-[49.375rem]:mt-5">
        <ul role="list" className="flex flex-wrap gap-1">
          {bar.map((letter) =>
            present.has(letter) ? (
              <li key={letter}>
                <a
                  href={`#${letterId(letter)}`}
                  className={`${tile} border border-kb-line font-[680] text-link no-underline hover:bg-kb-hover hover:underline underline-offset-4 ${browseFocus}`}
                >
                  <LetterLabel letter={letter} />
                </a>
              </li>
            ) : (
              // No guides start with it. Shown so the bar reads A to Z, but hidden from screen
              // readers, which hear only the letters they can go to.
              <li key={letter} aria-hidden="true">
                <span className={`${tile} text-kb-muted opacity-55`}>{letter}</span>
              </li>
            ),
          )}
        </ul>
      </nav>

      <div className="@container/guides mt-8 grid gap-7 max-[49.375rem]:mt-6 max-[33.125rem]:gap-6">
        {groups.map((group) => (
          <div key={group.id} className="not-first:border-t not-first:border-kb-line not-first:pt-6 max-[33.125rem]:not-first:pt-5">
            <div className="mb-2 flex items-center gap-x-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id={group.id} className="text-2xl leading-[1.15] font-[750] tracking-[-0.035em] text-kb-heading">
                  <LetterLabel letter={group.letter} />
                </h2>
                <p className="text-[0.8125rem] whitespace-nowrap text-kb-muted">{guideCount(group.guides.length)}</p>
              </div>
              {/* 44px tall on phones and touch screens, with negative margins so the row keeps its height. */}
              <a
                href={`#${LETTERS_ID}`}
                className={`inline-flex flex-none min-h-8 items-center gap-1 rounded-sm text-[0.8125rem] font-[650] whitespace-nowrap text-link underline-offset-4 hover:underline max-[49.375rem]:-my-1.5 max-[49.375rem]:min-h-11 pointer-coarse:-my-1.5 pointer-coarse:min-h-11 ${browseFocus}`}
              >
                Back to letters
                <ArrowUpIcon aria-hidden="true" className="size-3.5 flex-none" />
              </a>
            </div>
            <GuideColumns guides={group.guides} columns={3} />
          </div>
        ))}
      </div>
    </>
  );
}
