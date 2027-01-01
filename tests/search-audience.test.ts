import { describe, expect, it } from "vitest";
import {
  audienceSearchNotice, inferSearchAudience, onlyExclusions, searchedAudiencePhrase, searchPageHref,
  type AudienceSearchOutcome,
} from "@/lib/search-audience";

const audienceOf = (query: string) => inferSearchAudience(query)?.audience ?? null;
const restOf = (query: string) => inferSearchAudience(query)?.rest;

describe("inferSearchAudience", () => {
  it("reads student words, plural and possessive, whatever their case", () => {
    for (const query of ["student", "Students", "STUDENT'S email", "students' printing", "student’s email", "students’ grades"]) {
      expect(audienceOf(query), query).toBe("students");
    }
  });

  it("reads faculty and staff words, and the phrases for both", () => {
    for (const query of [
      "faculty", "Staff", "employee", "employees", "employee's laptop", "employees' payroll", "staff's email",
      "faculty and staff", "Faculty & Staff", "staff and faculty", "faculty-staff", "faculty–staff", "faculty/staff",
    ]) {
      expect(audienceOf(query), query).toBe("faculty_staff");
    }
  });

  it("takes the audience words out of the rest of the search", () => {
    expect(restOf("students vpn")).toBe("vpn");
    expect(restOf("vpn for students")).toBe("vpn for");
    expect(restOf("faculty email")).toBe("email");
    expect(restOf("reset faculty and staff password")).toBe("reset password");
    expect(restOf("Wi-Fi, students?")).toBe("Wi-Fi,");
    expect(restOf("(staff) printing")).toBe("printing");
  });

  it("leaves nothing when the rest says nothing on its own", () => {
    for (const query of ["student", "students", "for students", "students only", "all faculty and staff", "faculty & staff", "staff?"]) {
      expect(restOf(query), query).toBe("");
    }
  });

  it("ignores words that only start with or contain an audience word", () => {
    for (const query of ["staffing", "studentship", "student-worker hours", "employeeid", "faculty-led trips", "substaff"]) {
      expect(inferSearchAudience(query), query).toBeNull();
    }
  });

  it("picks nothing when the search names both audiences", () => {
    for (const query of ["students and faculty", "student staff", "employee student discounts", "faculty students"]) {
      expect(inferSearchAudience(query), query).toBeNull();
    }
  });

  it("leaves words in quoted phrases and excluded words alone", () => {
    expect(inferSearchAudience('"student loan"')).toBeNull();
    expect(inferSearchAudience("“staff directory”")).toBeNull();
    expect(inferSearchAudience("vpn -staff")).toBeNull();
    expect(inferSearchAudience('"student loan')).toBeNull();
    // Only the words outside the quotes count, and the phrase stays as it was typed.
    expect(inferSearchAudience('student "wifi password"')).toEqual({ audience: "students", rest: '"wifi password"', excluded: [] });
    expect(inferSearchAudience('staff "student worker" -payroll'))
      .toEqual({ audience: "faculty_staff", rest: '"student worker" -payroll', excluded: [] });
    expect(inferSearchAudience('"student"')).toBeNull();
  });

  it("picks nothing for a search with no audience word", () => {
    for (const query of ["", "vpn", "reset password", "and", "-student"]) expect(inferSearchAudience(query), query).toBeNull();
  });
});

describe("inferSearchAudience with excluded words", () => {
  it("treats a rest of only exclusions as the bare audience word, keeping what to leave out", () => {
    expect(inferSearchAudience("student -vpn")).toEqual({ audience: "students", rest: "", excluded: ["vpn"] });
    expect(inferSearchAudience("students -faculty")).toEqual({ audience: "students", rest: "", excluded: ["faculty"] });
    expect(inferSearchAudience("staff -payroll")).toEqual({ audience: "faculty_staff", rest: "", excluded: ["payroll"] });
    expect(inferSearchAudience("student -vpn -wifi")).toEqual({ audience: "students", rest: "", excluded: ["vpn", "wifi"] });
    expect(inferSearchAudience("for students -vpn")).toEqual({ audience: "students", rest: "", excluded: ["vpn"] });
    expect(inferSearchAudience("student")).toEqual({ audience: "students", rest: "", excluded: [] });
  });

  it("keeps an excluded phrase whole, with its '-' and no space after it", () => {
    expect(inferSearchAudience('student -"vpn client"')).toEqual({ audience: "students", rest: "", excluded: ['"vpn client"'] });
    expect(inferSearchAudience('student wifi -"vpn client"')).toEqual({ audience: "students", rest: 'wifi -"vpn client"', excluded: [] });
    // A "-" with spaces after it still excludes what follows, as in websearch_to_tsquery().
    expect(inferSearchAudience('student - "vpn client"')).toEqual({ audience: "students", rest: "", excluded: ['"vpn client"'] });
    expect(inferSearchAudience("student - vpn")).toEqual({ audience: "students", rest: "", excluded: ["vpn"] });
    // An excluded phrase with an audience word in it names no audience.
    expect(inferSearchAudience('vpn -"student loan"')).toBeNull();
  });

  it("keeps the exclusions in the rest when something else is searched for", () => {
    expect(inferSearchAudience("students vpn -mac")).toEqual({ audience: "students", rest: "vpn -mac", excluded: [] });
    expect(inferSearchAudience("students vpn - mac")).toEqual({ audience: "students", rest: "vpn -mac", excluded: [] });
  });

  it("reads dashes as websearch_to_tsquery() does", () => {
    // Excluded with a space after the "-", so it names no audience.
    expect(inferSearchAudience("vpn - staff")).toBeNull();
    // Two dashes cancel out, so "--vpn" is something to look for; a "-" at the end is nothing.
    expect(inferSearchAudience("student --vpn")).toEqual({ audience: "students", rest: "--vpn", excluded: [] });
    expect(inferSearchAudience("student -")).toEqual({ audience: "students", rest: "", excluded: [] });
    expect(inferSearchAudience("student -,")).toEqual({ audience: "students", rest: "", excluded: [","] });
  });
});

describe("onlyExclusions", () => {
  it("finds searches with nothing to look for but exclusions, fillers around them included", () => {
    for (const query of [
      "-vpn", "the -vpn", "-student", "-vpn -wifi", '-"vpn client"', '- "vpn client"', "- vpn", "for the -vpn", "-the",
    ]) {
      expect(onlyExclusions(query), query).toBe(true);
    }
  });

  it("leaves alone searches with a word or phrase to look for, or no exclusion", () => {
    for (const query of [
      "vpn -wifi", "-wifi vpn", '"vpn client" -mac', "--vpn", "wi-fi", "vpn-client", "the", "for", "", "-", "vpn -", "student -vpn",
    ]) {
      expect(onlyExclusions(query), query).toBe(false);
    }
  });

  it("reads the rest of an audience search by the same rule", () => {
    // Whatever onlyExclusions() says of the rest is whether inferSearchAudience() leaves it "".
    for (const rest of ["-vpn", "the -vpn", '-"vpn client"', "vpn -wifi", "for -vpn -wifi"]) {
      expect(restOf(`student ${rest}`) === "", rest).toBe(onlyExclusions(rest));
    }
  });
});

describe("audienceSearchNotice", () => {
  const guides = (...audiences: AudienceSearchOutcome["shown"][number]["audience"][]) => audiences.map((audience) => ({ audience }));
  const notice = (outcome: Partial<AudienceSearchOutcome>, brief = false) =>
    audienceSearchNotice({ audience: "students", shown: [], taggedLeftOut: false, otherLeftOut: false, ...outcome }, brief);

  it("says one audience comes first only when both tiers are listed", () => {
    expect(notice({ shown: guides("students", "everyone") }))
      .toBe("Showing guides for students first, then guides for everyone, because your search mentions students.");
    expect(notice({ shown: guides("students", "everyone") }, true)).toBe("Showing guides for students first, then guides for everyone.");
    expect(notice({ audience: "faculty_staff", shown: guides("faculty_staff") }))
      .toBe("Showing guides for faculty and staff, because your search mentions faculty and staff.");
  });

  it("says no guide for the audience matched when only guides for everyone are listed", () => {
    expect(notice({ shown: guides("everyone") })).toBe(
      "No guides for students match, so these are guides for everyone. Guides only for faculty and staff are not shown, "
      + "because your search mentions students.",
    );
    expect(notice({ shown: guides("everyone") }, true)).toBe("No guides for students match. Showing guides for everyone.");
    // Guides for students that match only "student" were left out: never say none matched.
    expect(notice({ shown: guides("everyone"), taggedLeftOut: true }))
      .toBe("Showing guides for everyone. Some matching guides were left out, because your search mentions students.");
  });

  it("names the other audience as left out only when it was all that was", () => {
    expect(notice({ otherLeftOut: true })).toBe("Guides only for faculty and staff were left out, because your search mentions students.");
    expect(notice({ audience: "faculty_staff", otherLeftOut: true }, true)).toBe("Guides only for students were left out.");
    expect(notice({ taggedLeftOut: true, otherLeftOut: true })).toBe("Some matching guides were left out, because your search mentions students.");
    expect(notice({ taggedLeftOut: true }, true)).toBe("Some matching guides were left out.");
    expect(notice({})).toBeNull();
  });
});

describe("search addresses", () => {
  it("keeps a chosen filter, ?audience=all included, and leaves out none", () => {
    expect(searchPageHref("student", null)).toBe("/search?q=student");
    expect(searchPageHref("student", "all")).toBe("/search?q=student&audience=all");
    expect(searchPageHref("vpn", "faculty-staff")).toBe("/search?q=vpn&audience=faculty-staff");
    expect(searchPageHref("", "students")).toBe("/search?audience=students");
    expect(searchPageHref("", null)).toBe("/search");
  });

  it("names each audience as the notices say it", () => {
    expect(searchedAudiencePhrase("students")).toBe("students");
    expect(searchedAudiencePhrase("faculty_staff")).toBe("faculty and staff");
  });
});
