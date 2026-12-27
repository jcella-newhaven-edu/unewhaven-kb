import { describe, expect, it } from "vitest";
import { DIGITS, OTHER, groupByLetter, letterFor, letterId } from "@/app/articles/a-to-z";

const guide = (title: string, slug = title.toLowerCase().replace(/\W+/g, "-")) => ({ slug, title });
const shape = (guides: { slug: string; title: string }[]) =>
  groupByLetter(guides).map((group) => [group.letter, group.guides.map((g) => g.title)]);

describe("letterFor", () => {
  it("uses the first letter, in capitals", () => {
    expect(letterFor("Reset your password")).toBe("R");
    expect(letterFor("eduroam on a phone")).toBe("E");
  });

  it("folds accents", () => {
    expect(letterFor("École login")).toBe("E");
    expect(letterFor("Ñandú printer")).toBe("N");
    expect(letterFor("Å")).toBe("A");
  });

  it("skips leading punctuation and quotes", () => {
    expect(letterFor("“Access denied” errors")).toBe("A");
    expect(letterFor("\"Quoted\" title")).toBe("Q");
    expect(letterFor("(Optional) VPN setup")).toBe("O");
    expect(letterFor("  ...and more")).toBe("A");
    expect(letterFor("¿Qué pasa?")).toBe("Q");
    // @ is punctuation too.
    expect(letterFor("@home Wi-Fi")).toBe("H");
  });

  it("puts titles that start with a digit under 0–9", () => {
    expect(letterFor("3D printing")).toBe(DIGITS);
    expect(letterFor("“2-step” sign-in")).toBe(DIGITS);
  });

  it("puts anything else under #", () => {
    expect(letterFor("Ωmega lab")).toBe(OTHER);
    expect(letterFor("€uro payments")).toBe(OTHER);
    expect(letterFor("+1 dialing")).toBe(OTHER);
    expect(letterFor("Ærø")).toBe(OTHER);
    expect(letterFor("“”")).toBe(OTHER);
    expect(letterFor("")).toBe(OTHER);
  });
});

describe("letterId", () => {
  it("gives every group an id that's safe in a URL fragment", () => {
    expect([letterId("A"), letterId(DIGITS), letterId(OTHER)]).toEqual(["letter-a", "letter-0-9", "letter-other"]);
  });
});

describe("groupByLetter", () => {
  it("orders 0–9, then A to Z, then #, leaving out letters with no guides", () => {
    expect(shape([guide("Wi-Fi"), guide("€uro"), guide("Accounts"), guide("365 apps"), guide("Calendar")]).map(([letter]) => letter))
      .toEqual([DIGITS, "A", "C", "W", OTHER]);
  });

  it("sorts ignoring case, accents and leading punctuation, with numbers in number order", () => {
    expect(shape([
      guide("step 10 of setup"),
      guide("Step 2 of setup"),
      guide("“Sign-in failed”"),
      guide("Scan to email"),
      guide("Éxito"),
      guide("email signature"),
    ])).toEqual([
      ["E", ["email signature", "Éxito"]],
      ["S", ["Scan to email", "“Sign-in failed”", "Step 2 of setup", "step 10 of setup"]],
    ]);
  });

  it("breaks ties between titles that sort the same by slug", () => {
    expect(groupByLetter([guide("Printing", "printing-b"), guide("printing", "printing-a")])[0].guides.map((g) => g.slug))
      .toEqual(["printing-a", "printing-b"]);
  });

  it("lists a guide filed under several topics once", () => {
    // As getAllArticles() might give it, with its topics, if a join ever repeated a row.
    const listed = { slug: "print-code", title: "Print with a sign-in code", topicSlugs: ["printing", "mfa"] };
    const groups = groupByLetter([listed, { ...listed }]);
    expect(groups).toEqual([{
      letter: "P",
      id: "letter-p",
      guides: [{ slug: "print-code", title: "Print with a sign-in code", href: "/articles/print-code" }],
    }]);
  });

  it("links each guide to its page", () => {
    expect(groupByLetter([guide("My guide", "my guide")])[0].guides[0].href).toBe("/articles/my%20guide");
  });

  it("is empty with no guides", () => {
    expect(groupByLetter([])).toEqual([]);
  });
});
