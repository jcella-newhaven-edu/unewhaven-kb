import { describe, expect, it } from "vitest";
import { allAudiencesSearchHref, inferSearchAudience, searchedAudiencePhrase, searchPageHref } from "@/lib/search-audience";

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
    expect(inferSearchAudience('student "wifi password"')).toEqual({ audience: "students", rest: '"wifi password"' });
    expect(inferSearchAudience('staff "student worker" -payroll')).toEqual({ audience: "faculty_staff", rest: '"student worker" -payroll' });
    expect(inferSearchAudience('"student"')).toBeNull();
  });

  it("picks nothing for a search with no audience word", () => {
    for (const query of ["", "vpn", "reset password", "and", "-student"]) expect(inferSearchAudience(query), query).toBeNull();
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

  it("asks for every audience only when the words would pick one", () => {
    expect(allAudiencesSearchHref("students vpn")).toBe("/search?q=students+vpn&audience=all");
    expect(allAudiencesSearchHref("vpn")).toBe("/search?q=vpn");
  });

  it("names each audience as the notices say it", () => {
    expect(searchedAudiencePhrase("students")).toBe("students");
    expect(searchedAudiencePhrase("faculty_staff")).toBe("faculty and staff");
  });
});
