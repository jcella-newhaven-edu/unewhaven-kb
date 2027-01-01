import { describe, expect, it } from "vitest";
import { articleChanges, articleTopicList, auditPersonName } from "@/lib/admin/audit";
import type { ArticleAudience } from "@/lib/article-audience";
import {
  activityHref,
  AUDIT_ACTION_PATTERN,
  AUDIT_DETAILS_MAX_BYTES,
  AUDIT_MAX_PAGE,
  auditActions,
  auditEntityTypes,
  canMergeDraftSave,
  describeAuditEvent,
  isAuditAction,
  mergeDraftSaveDetails,
  parseActivityFilters,
  sanitizeAuditDetails,
  untitledAuditTopics,
  withAuditTopicTitles,
  type AuditDetails,
} from "@/lib/audit-events";

describe("the action catalog", () => {
  it("names every action in the form the database checks, with a known entity and a label", () => {
    const labels = new Set<string>();
    for (const [action, { entity, label }] of Object.entries(auditActions)) {
      expect(action).toMatch(AUDIT_ACTION_PATTERN);
      expect(action.length).toBeLessThanOrEqual(64);
      expect(action.split(".")[0], action).toBe(entity);
      expect(auditEntityTypes).toContain(entity);
      expect(label.trim()).not.toBe("");
      labels.add(label);
    }
    expect(labels.size).toBe(Object.keys(auditActions).length);
  });

  it("only accepts catalog names", () => {
    expect(isAuditAction("article.published")).toBe(true);
    for (const value of ["article.Published", "toString", "__proto__", "constructor", "", null, 1]) {
      expect(isAuditAction(value), String(value)).toBe(false);
    }
  });
});

describe("sanitizeAuditDetails", () => {
  it("drops keys that could hold secrets, personal data or article bodies", () => {
    expect(sanitizeAuditDetails({
      title: { from: "A", to: "B" },
      token: "t", sessionId: "s", refresh_token: "r", clientSecret: "c", password: "p", cookie: "k",
      email: "a@example.edu", userEmail: "b@example.edu", ip: "10.0.0.1", ipAddress: "10.0.0.1", forwardedFor: "10.0.0.2",
      body: { type: "doc" }, bodyText: "All the steps", content: "Image bytes", authorization: "Bearer abc",
      nested: { accessToken: "x", kept: 1 },
      contentType: "image/png",
    })).toEqual({ title: { from: "A", to: "B" }, nested: { kept: 1 }, contentType: "image/png" });
  });

  it("masks email addresses and tokens in text", () => {
    expect(sanitizeAuditDetails({
      owner: { from: "pat@newhaven.edu", to: "Pat" },
      note: "Bearer abc.def and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
    })).toEqual({ owner: { from: "[email]", to: "Pat" }, note: "Bearer [redacted] and [token]" });
  });

  it("keeps plain JSON only, capping text, lists and depth", () => {
    const cleaned = sanitizeAuditDetails({
      long: "x".repeat(600),
      list: Array.from({ length: 60 }, (_, index) => index),
      when: new Date("2026-12-24T15:00:00Z"),
      nan: Number.NaN,
      big: BigInt(10),
      map: new Map([["a", 1]]),
      fn: () => 1,
      deep: { a: { b: { c: { d: "too deep" } } } },
      missing: undefined,
      empty: null,
    });
    expect(cleaned.long).toBe(`${"x".repeat(499)}…`);
    expect(cleaned.list).toHaveLength(50);
    expect(cleaned).toMatchObject({ when: "2026-12-24T15:00:00.000Z", big: "10", empty: null, deep: { a: { b: { c: {} } } } });
    for (const key of ["nan", "map", "fn", "missing"]) expect(cleaned).not.toHaveProperty(key);
  });

  it("keeps a getting started group's intro and link whole, still masking email addresses", () => {
    const intro = `Write to pat@example.edu. ${"x".repeat(900)}`;
    const externalUrl = `https://example.edu/${"y".repeat(1900)}`;
    const cleaned = sanitizeAuditDetails({ intro, externalUrl: { from: "https://example.edu/", to: externalUrl }, other: "z".repeat(600) });
    expect(cleaned.intro).toBe(intro.replace("pat@example.edu", "[email]"));
    expect(cleaned.externalUrl).toEqual({ from: "https://example.edu/", to: externalUrl });
    expect(cleaned.other).toBe(`${"z".repeat(499)}…`);
    // Past the form's limits, they are capped too.
    expect(sanitizeAuditDetails({ intro: "x".repeat(1200) }).intro).toBe(`${"x".repeat(999)}…`);
    // Keys an object inherits get no allowance.
    expect(sanitizeAuditDetails({ toString: "x".repeat(600) }).toString).toBe(`${"x".repeat(499)}…`);
  });

  it("returns an empty object for anything but an object, and a note for details too large to keep", () => {
    for (const value of [null, "text", 1, ["a"]]) expect(sanitizeAuditDetails(value)).toEqual({});
    const large = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`field${index}`, "x".repeat(500)]));
    expect(JSON.stringify(large).length).toBeGreaterThan(AUDIT_DETAILS_MAX_BYTES);
    expect(sanitizeAuditDetails(large)).toEqual({ omitted: "The details were too large to keep." });
  });
});

describe("merging draft saves", () => {
  const now = new Date("2026-12-24T15:00:00Z");
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const latest = {
    action: "article.draft_saved", actorId: "pat", occurredAt: minutesAgo(20), lastOccurredAt: minutesAgo(10), importedSince: false,
  };

  it("merges the same person's save within 30 minutes of their last one", () => {
    expect(canMergeDraftSave(latest, "pat", now)).toBe(true);
    expect(canMergeDraftSave({ ...latest, lastOccurredAt: minutesAgo(30) }, "pat", now)).toBe(true);
  });

  it("doesn't merge after 30 minutes, for someone else, after another event, or with no person", () => {
    expect(canMergeDraftSave({ ...latest, lastOccurredAt: minutesAgo(31) }, "pat", now)).toBe(false);
    expect(canMergeDraftSave(latest, "sam", now)).toBe(false);
    expect(canMergeDraftSave({ ...latest, action: "article.published" }, "pat", now)).toBe(false);
    expect(canMergeDraftSave(undefined, "pat", now)).toBe(false);
    expect(canMergeDraftSave({ ...latest, actorId: null }, null, now)).toBe(false);
  });

  it("merges into an event for at most an hour from its first save", () => {
    expect(canMergeDraftSave({ ...latest, occurredAt: minutesAgo(60) }, "pat", now)).toBe(true);
    expect(canMergeDraftSave({ ...latest, occurredAt: minutesAgo(61) }, "pat", now)).toBe(false);
  });

  it("doesn't merge after an import that changed the article", () => {
    expect(canMergeDraftSave({ ...latest, importedSince: true }, "pat", now)).toBe(false);
  });

  it("keeps every changed field, from its first value to its latest, and the latest revision", () => {
    const first: AuditDetails = { changed: ["title"], title: { from: "A", to: "B" }, revisionId: "1" };
    const second: AuditDetails = { changed: ["title", "content"], title: { from: "B", to: "C" }, revisionId: "2" };
    expect(mergeDraftSaveDetails(first, second)).toEqual({
      changed: ["title", "content"], title: { from: "A", to: "C" }, revisionId: "2",
    });
    const third: AuditDetails = { changed: ["slug"], slug: { from: "old", to: "new" }, revisionId: "2" };
    expect(mergeDraftSaveDetails(first, third)).toEqual({
      changed: ["title", "slug"], title: { from: "A", to: "B" }, slug: { from: "old", to: "new" }, revisionId: "2",
    });
  });

  it("leaves out a field that was changed and then changed back", () => {
    const first: AuditDetails = { changed: ["title", "content"], title: { from: "A", to: "B" } };
    const second: AuditDetails = { changed: ["title"], title: { from: "B", to: "A" } };
    expect(mergeDraftSaveDetails(first, second)).toEqual({ changed: ["content"] });
  });
});

describe("topic names in events", () => {
  const wifi = { slug: "wifi-network", title: "Wi-Fi & Network" };
  const software = { slug: "software", title: "Software" };
  const describeTopics = (topics: AuditDetails["topics"]) =>
    describeAuditEvent({ action: "article.topics_changed", details: { topics }, entityLabel: "VPN setup", entityId: "vpn", repeatCount: 1 });

  it("shows the titles stored with an event instead of slugs", () => {
    expect(describeTopics({ from: [software], to: [wifi, software] }).summary)
      .toBe("Changed the topics of “VPN setup” from Software to Wi-Fi & Network, Software");
    expect(describeAuditEvent({
      action: "topic.updated", entityLabel: "VPN", entityId: "vpn", repeatCount: 1,
      details: { changed: ["parentSlug"], parentSlug: { from: null, to: wifi } },
    }).detail).toBe("Changed parent topic from top level to Wi-Fi & Network.");
    expect(describeAuditEvent({
      action: "content.exported", entityLabel: null, entityId: null, repeatCount: 1,
      details: { scope: "topic", topic: wifi, articles: 1 },
    }).summary).toBe("Exported topic “Wi-Fi & Network”");
    expect(describeAuditEvent({
      action: "article.draft_saved", entityLabel: "VPN setup", entityId: "vpn", repeatCount: 1,
      details: { changed: ["topics"], topics: { from: [software], to: [wifi] } },
    }).detail).toBe("Changed topics from Software to Wi-Fi & Network.");
  });

  it("falls back to the slug for a topic without a title", () => {
    expect(describeTopics({ from: ["software"], to: [{ slug: "gone" }, wifi] }).summary)
      .toBe("Changed the topics of “VPN setup” from software to gone, Wi-Fi & Network");
  });

  it("finds the topic slugs still without titles, and adds the titles it knows", () => {
    const details: AuditDetails = {
      topics: { from: ["software", wifi], to: ["software", "gone"] },
      parentSlug: { from: "software", to: null },
      topic: "software",
      changed: ["topics"],
    };
    expect(untitledAuditTopics(details).sort()).toEqual(["gone", "software"]);
    // Plain lists, such as an article's topics when it was created, are left alone.
    expect(untitledAuditTopics({ topics: ["software"] })).toEqual([]);
    expect(untitledAuditTopics({ topics: { created: 1, updated: 0 } })).toEqual([]);

    expect(withAuditTopicTitles(details, new Map([["software", "Software"], ["wifi-network", "Renamed"]]))).toEqual({
      topics: { from: [software, wifi], to: [software, "gone"] },
      parentSlug: { from: software, to: null },
      topic: software,
      changed: ["topics"],
    });
  });

  it("treats a merged save that only renamed a topic in between as no topic change", () => {
    const first: AuditDetails = { changed: ["topics"], topics: { from: [wifi], to: [software] } };
    const second: AuditDetails = { changed: ["topics"], topics: { from: [software], to: [{ slug: "wifi-network", title: "Wireless" }] } };
    expect(mergeDraftSaveDetails(first, second)).toEqual({ changed: [] });
  });
});

describe("describeAuditEvent", () => {
  const describe_ = (action: string, details: AuditDetails = {}, entityLabel: string | null = "VPN setup", repeatCount = 1) =>
    describeAuditEvent({ action, details, entityLabel, entityId: "vpn", repeatCount });

  it("describes review requests, naming the student worker but never quoting the note", () => {
    expect(describe_("article.review_requested", { workingDraft: true, resubmitted: false }))
      .toEqual({ summary: "Submitted the working draft of “VPN setup” for review", detail: null });
    expect(describe_("article.review_requested", { workingDraft: false, resubmitted: true }))
      .toEqual({ summary: "Submitted “VPN setup” for review", detail: "Submitted again after changes were asked for." });
    expect(describe_("article.review_withdrawn")).toEqual({ summary: "Withdrew “VPN setup” from review", detail: null });
    expect(describe_("article.review_withdrawn", { byImport: true, submittedBy: "Sam Student", returned: false })).toEqual({
      summary: "Ended the review submission of “VPN setup” by Sam Student",
      detail: "An import replaced the submitted changes.",
    });
    expect(describe_("article.review_returned", { submittedBy: "Sam Student", noteLength: 42 })).toEqual({
      summary: "Returned “VPN setup” to Sam Student with a note (42 characters)",
      detail: "Not published. The note is shown in the editor.",
    });
    expect(describe_("article.published", { changed: ["content"], submittedBy: "Sam Student" })).toEqual({
      summary: "Published “VPN setup”, approving the changes Sam Student submitted for review",
      detail: "Changed content.",
    });
    expect(describe_("article.draft_discarded", { changed: ["content"], submittedBy: "Sam Student" })).toEqual({
      summary: "Discarded the working draft of “VPN setup”, ending the review submission by Sam Student",
      detail: null,
    });
    expect(describe_("article.draft_discarded", { changed: ["content"] }))
      .toEqual({ summary: "Discarded the working draft of “VPN setup”", detail: null });
    expect(describe_("account.role_changed", { role: { from: "student_worker", to: "editor" } }, "Sam Student").summary)
      .toBe("Role of “Sam Student” changed from Student worker to Editor");
  });

  it("describes getting started group changes", () => {
    const label = "Faculty and staff";
    expect(describe_("getting_started.created", { kind: "page", published: false, guides: ["Set up Duo"] }, label)).toEqual({
      summary: "Created getting started group “Faculty and staff”",
      detail: "It is a page on this site.",
    });
    expect(describe_("getting_started.created", { kind: "link", published: true, externalUrl: "https://example.edu/" }, "Students"))
      .toEqual({ summary: "Created and published getting started group “Students”", detail: "It is a link to another site." });
    expect(describe_("getting_started.updated", {
      changed: ["title", "intro", "kind", "guides", "published"],
      title: { from: "Faculty", to: "Faculty and staff" },
      kind: { from: "link", to: "page" },
      guides: { from: [], to: ["Set up Duo", "Connect to Wi-Fi"] },
      published: { from: false, to: true },
    }, label).detail).toBe(
      "Changed title from “Faculty” to “Faculty and staff”; intro; type from link to another site to page on this site; "
      + "guides from none to Set up Duo, Connect to Wi-Fi; visibility from not published to published.",
    );
    expect(describe_("getting_started.updated", { changed: [] }, label).detail).toBe("Saved with no changes.");
    expect(describe_("getting_started.moved", { position: { from: 2, to: 1 } }, label))
      .toEqual({ summary: "Moved getting started group “Faculty and staff” from position 2 to 1", detail: null });
    expect(describe_("getting_started.deleted", {
      slug: "faculty-and-staff", title: "Faculty and staff", kind: "page", published: true,
      intro: "First paragraph.\n\nSecond paragraph.", guides: ["set-up-duo", "connect-to-wifi"],
    }, label)).toEqual({
      summary: "Deleted getting started group “Faculty and staff”",
      detail: "It was a published page on this site. URL slug: faculty-and-staff. Guides, in order, by URL slug: set-up-duo, connect-to-wifi.\n"
        + "Intro:\nFirst paragraph.\n\nSecond paragraph.",
    });
    expect(describe_("getting_started.deleted", { slug: "empty", kind: "page", published: false, intro: "", guides: [] }, label).detail)
      .toBe("It was an unpublished page on this site. URL slug: empty. It listed no guides.");
    expect(describe_("getting_started.deleted", {
      slug: "students", kind: "link", published: true, intro: "", externalUrl: "https://example.edu/start/",
    }, "Students").detail).toBe("It was a published link to another site, https://example.edu/start/. URL slug: students.");
    expect(describe_("getting_started.deleted", {}, label))
      .toEqual({ summary: "Deleted getting started group “Faculty and staff”", detail: null });
  });

  it("describes search synonym changes and keyword changes", () => {
    const label = "wifi, wireless";
    expect(describe_("synonym.created", { terms: ["wifi", "wireless"] }, label)).toEqual({
      summary: "Added search synonyms “wifi, wireless”",
      detail: "Searches with few results for one of these terms also find the others.",
    });
    expect(describe_("synonym.updated", { changed: ["terms"], terms: { from: ["wifi", "wireless"], to: ["wifi", "wireless", "wlan"] } }, label))
      .toEqual({ summary: "Changed search synonyms “wifi, wireless”", detail: "Changed terms from wifi, wireless to wifi, wireless, wlan." });
    expect(describe_("synonym.updated", { changed: [] }, label).detail).toBe("Saved with no changes.");
    expect(describe_("synonym.deleted", { terms: ["wifi", "wireless"] }, label))
      .toEqual({ summary: "Deleted search synonyms “wifi, wireless”", detail: null });
    expect(describe_("article.draft_saved", { changed: ["keywords"], keywords: { from: [], to: ["Duo", "2FA"] } }).detail)
      .toBe("Changed search keywords from none to Duo, 2FA.");
    expect(describe_("article.draft_saved", { changed: ["relatedGuides"], relatedGuides: { from: ["duo"], to: ["wifi", "duo"] } }).detail)
      .toBe("Changed related guides from duo to wifi, duo.");
    expect(describe_("article.draft_saved", { changed: ["audience"], audience: { from: "everyone", to: "students" } }).detail)
      .toBe("Changed audience from Everyone to Students.");
    expect(describe_("article.published", { changed: ["audience"], audience: { from: "students", to: "faculty_staff" } }).detail)
      .toBe("Changed audience from Students to Faculty and staff.");
    // A new article records its audience only when it isn't for everyone.
    expect(describe_("article.created", { published: false, audience: "faculty_staff" }).detail).toBe("Audience: Faculty and staff.");
    expect(describe_("article.created", { published: false }).detail).toBeNull();
  });

  it("describes article changes in plain English", () => {
    expect(describe_("article.published", { changed: [] })).toEqual({ summary: "Published “VPN setup”", detail: null });
    expect(describe_("article.published", { firstPublish: true, changed: ["content"] }))
      .toEqual({ summary: "Published “VPN setup” for the first time", detail: "Changed content." });
    expect(describe_("article.slug_changed", { slug: { from: "vpn", to: "vpn-setup" } }).summary)
      .toBe("Changed the URL slug of “VPN setup” from vpn to vpn-setup");
    expect(describe_("article.draft_saved", { changed: ["title", "content"], title: { from: "VPN", to: "VPN setup" } }, "VPN setup", 4))
      .toEqual({ summary: "Saved draft “VPN setup” (4 saves)", detail: "Changed title from “VPN” to “VPN setup”; content." });
    expect(describe_("article.draft_saved", { changed: ["content"], workingDraft: true }).summary)
      .toBe("Saved a working draft of “VPN setup”");
    expect(describe_("article.created", { published: true }).summary).toBe("Created and published “VPN setup”");
    expect(describe_("article.created", { published: false }).summary).toBe("Created “VPN setup” as a draft");
    expect(describe_("article.duplicated", { sourceSlug: "vpn", sourceTitle: "VPN", copied: "working-draft" }, "VPN setup (copy)"))
      .toEqual({
        summary: "Created “VPN setup (copy)” as a draft copy of “VPN”",
        detail: "Copied the working draft. The original’s URL slug is vpn.",
      });
    expect(describe_("article.duplicated", { sourceSlug: "vpn", copied: "published" }, "VPN (copy)").detail)
      .toBe("Copied the published version. The original’s URL slug is vpn.");
    expect(describe_("article.duplicated", {}, "VPN (copy)"))
      .toEqual({ summary: "Created “VPN (copy)” as a draft copy of another article", detail: "Copied the article." });
    expect(describe_("article.topics_changed", { topics: { from: ["it"], to: ["network", "it"] } }).summary)
      .toBe("Changed the topics of “VPN setup” from it to network, it");
    expect(describe_("article.revision_restored", { revisionId: "12", workingDraft: true, changed: [] }).summary)
      .toBe("Restored revision 12 of “VPN setup” as a working draft");
    expect(describe_("article.trashed", { wasPublished: true }))
      .toEqual({ summary: "Moved “VPN setup” to the trash", detail: "It was published and is now unpublished." });
    expect(describe_("article.trashed", { wasPublished: false }).detail).toBe("It was a draft.");
    expect(describe_("article.restored", { wasPublished: true }))
      .toEqual({ summary: "Restored “VPN setup” from the trash", detail: "It was published before; it comes back unpublished." });
    expect(describe_("article.purged", { automatic: false, deletedBy: "Pat Admin", deletedAt: "2026-12-01T15:00:00.000Z", wasPublished: true }))
      .toEqual({
        summary: "Deleted “VPN setup” permanently",
        detail: "Moved to the trash by Pat Admin on Dec 1, 2026, 10:00 AM EST. It had been published.",
      });
    expect(describe_("article.purged", { automatic: true, deletedBy: null, deletedAt: "2026-12-01T15:00:00.000Z", wasPublished: false }))
      .toEqual({
        summary: "Deleted “VPN setup” permanently after 30 days in the trash",
        detail: "Moved to the trash on Dec 1, 2026, 10:00 AM EST.",
      });
  });

  it("formats owners, review dates, alert severities and Eastern times", () => {
    expect(describe_("article.review_settings_changed", {
      changed: ["owner", "reviewDueOn"], owner: { from: null, to: "Pat" }, reviewDueOn: { from: "2027-01-15", to: null },
    }).detail).toBe("Changed review owner from nobody to Pat; review date from Jan 15, 2027 to none.");
    expect(describe_("article.reviewed", { reviewDueOn: { from: null, to: "2027-06-30" } }))
      .toEqual({ summary: "Marked “VPN setup” reviewed", detail: "Next review Jun 30, 2027." });
    // An impossible day shows as stored, not rolled into the next month.
    expect(describe_("article.reviewed", { reviewDueOn: { from: null, to: "2027-02-31" } }).detail).toBe("Next review 2027-02-31.");
    expect(describe_("alert.updated", {
      changed: ["severity", "endsAt"],
      severity: { from: "info", to: "outage" },
      endsAt: { from: "2026-12-24T17:00:00.000Z", to: "2026-07-01T16:00:00.000Z" },
    }, "Wi-Fi is down").detail).toBe("Changed severity from Notice to Outage; end from Dec 24, 2026, 12:00 PM EST to Jul 1, 2026, 12:00 PM EDT.");
    expect(describe_("alert.created", { severity: "outage" }, "Wi-Fi is down").summary).toBe("Posted outage alert “Wi-Fi is down”");
    expect(describe_("topic.updated", { changed: ["sortOrder", "description"], sortOrder: { from: 3, to: 1 } }, "Printing").detail)
      .toBe("Changed sort order from 3 to 1; description.");
    expect(describe_("topic.updated", { changed: [] }, "Printing").detail).toBe("Saved with no changes.");
  });

  it("describes imports, exports, uploads, cleanup and account events", () => {
    expect(describe_("content.imported", {
      mode: "update",
      articles: { created: 3, updated: 1, skipped: 0 },
      topics: { created: 1, updated: 0, skipped: 2 },
      images: { created: 2, reused: 0 },
    }, null)).toEqual({
      summary: "Imported content: 3 articles created, 1 article updated, 1 topic created, 2 images added",
      detail: "Imported updating existing content.",
    });
    expect(describe_("content.imported", { mode: "skip", articles: { created: 2 }, templateTextArticles: 1 }, null).detail)
      .toBe("Imported skipping existing content. 1 published article still had template text to replace.");
    expect(describe_("content.exported", { scope: "topic", topic: "it", articles: 4, topics: 2, images: 1 }, null))
      .toEqual({ summary: "Exported topic “it”", detail: "4 articles, 2 topics, 1 image." });
    expect(describe_("content.exported", { scope: "all" }, null).summary).toBe("Exported all content");
    expect(describe_("content.exported", {
      scope: "all", articles: 9, topics: 3, images: 0, synonymGroups: 2, gettingStartedGroups: 1,
    }, null).detail).toBe("9 articles, 3 topics, 0 images, 2 synonym groups, 1 getting started group.");
    expect(describe_("content.imported", {
      mode: "skip",
      synonymGroups: { created: 2, updated: 0, skipped: 1 },
      gettingStartedGroups: { created: 0, updated: 1, skipped: 0 },
    }, null).summary).toBe("Imported content: 2 synonym groups created, 1 getting started group updated");
    expect(describe_("image.uploaded", { contentType: "image/png", bytes: 153_600 }, null).summary).toBe("Uploaded PNG image (150 KB)");
    expect(describe_("image.cleanup", { removed: 1 }, null).summary).toBe("Removed 1 unused image");
    expect(describe_("account.created", { role: "editor" }, "Pat").summary).toBe("Account created for “Pat” at first sign-in");
    expect(describe_("account.role_changed", { role: { from: "editor", to: "admin" } }, "Pat").summary)
      .toBe("Role of “Pat” changed from Editor to Administrator");
  });

  it("shows the name of an action it doesn't know", () => {
    expect(describe_("article.archived", {}, "VPN setup")).toEqual({ summary: "article.archived “VPN setup”", detail: null });
    expect(describe_("article.archived", {}, null)).toEqual({ summary: "article.archived", detail: null });
  });
});

describe("parseActivityFilters", () => {
  const id = "7F0C2A52-4D9B-4F39-8F5E-6F3BB0F0B0A1";

  it("reads valid filters and ignores anything else", () => {
    expect(parseActivityFilters({
      actor: id, action: "article.published", article: "vpn-setup", from: "2026-12-01", to: "2026-12-24", page: "3",
    })).toEqual({
      actor: id.toLowerCase(), action: "article.published", article: "vpn-setup", invalidArticle: null, topic: null, alert: null,
      from: "2026-12-01", to: "2026-12-24", page: 3,
    });
    expect(parseActivityFilters({
      actor: "pat", action: "toString", article: "a/b", topic: ["one", "two"], alert: "not-an-id", from: "2026-02-30", to: "yesterday", page: "-1",
    })).toEqual({ actor: null, action: null, article: null, invalidArticle: "a/b", topic: null, alert: null, from: null, to: null, page: 1 });
    expect(parseActivityFilters({ from: "1999-12-31", to: "3000-01-01" })).toMatchObject({ from: null, to: null });
    expect(parseActivityFilters({ from: "2000-01-01", to: "2999-12-31" })).toMatchObject({ from: "2000-01-01", to: "2999-12-31" });
    expect(parseActivityFilters({ actor: "system" }).actor).toBe("system");
  });

  it("keeps an invalid article slug as typed, so the page can say it was ignored", () => {
    expect(parseActivityFilters({ article: " a/b " })).toMatchObject({ article: null, invalidArticle: "a/b" });
    expect(parseActivityFilters({ article: "x".repeat(201) })).toMatchObject({ article: null, invalidArticle: "x".repeat(200) });
    expect(parseActivityFilters({ article: "vpn" })).toMatchObject({ article: "vpn", invalidArticle: null });
    expect(parseActivityFilters({ article: "  " })).toMatchObject({ article: null, invalidArticle: null });
    expect(parseActivityFilters({})).toMatchObject({ article: null, invalidArticle: null });
  });

  it("puts dates in order and caps the page", () => {
    expect(parseActivityFilters({ from: "2026-12-24", to: "2026-12-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-24" });
    expect(parseActivityFilters({ page: "100000" }).page).toBe(AUDIT_MAX_PAGE);
    expect(parseActivityFilters({ page: "1.5" }).page).toBe(1);
  });

  it("builds links that read back as the same filters", () => {
    const filters = parseActivityFilters({ actor: "system", article: "vpn setup & more", page: "2" });
    const href = activityHref(filters);
    expect(href).toBe("/admin/activity?actor=system&article=vpn+setup+%26+more&page=2");
    expect(parseActivityFilters(Object.fromEntries(new URL(href, "https://kb.newhaven.edu").searchParams))).toEqual(filters);
    expect(activityHref(parseActivityFilters({}))).toBe("/admin/activity");
  });
});

describe("auditPersonName", () => {
  it("keeps a name but never stores an email address in its place", () => {
    expect(auditPersonName("  Pat   Admin ")).toBe("Pat Admin");
    expect(auditPersonName("pat.admin@newhaven.edu")).toBe("Unnamed account");
    expect(auditPersonName(" pat@newhaven.edu; sam@newhaven.edu ")).toBe("Unnamed account");
    expect(auditPersonName("")).toBe("Unnamed account");
    expect(auditPersonName(null)).toBe("Unnamed account");
    expect(auditPersonName("Pat (pat@newhaven.edu)")).toBe("Pat ([email])");
    expect(auditPersonName("mary.o'brien@newhaven.edu")).toBe("Unnamed account");
    expect(auditPersonName("José.García@newhaven.edu")).toBe("Unnamed account");
    expect(auditPersonName("jdoe_gmail.com#EXT#@unh.onmicrosoft.com")).toBe("Unnamed account");
    expect(auditPersonName("Mary O'Brien (mary.o'brien@newhaven.edu)")).toBe("Mary O'Brien ([email])");
    expect(auditPersonName("Pat @ Help Desk")).toBe("Unnamed account");
  });
});

describe("articleChanges", () => {
  const paragraph = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  const article = {
    slug: "vpn", title: "VPN", summary: "Off campus", topicSlug: "it", topicSlugs: ["it", "remote", "network"],
    body: paragraph("Steps"), bodyText: "Steps", keywords: [] as string[], relatedSlugs: [] as string[],
    audience: "everyone" as ArticleAudience,
  };

  it("lists the primary topic first and the others in order", () => {
    expect(articleTopicList(article)).toEqual(["it", "network", "remote"]);
  });

  it("names changed fields, copying only short values, never the summary or body", () => {
    expect(articleChanges(article, { ...article, topicSlugs: ["it", "network", "remote"] }, { slug: true, topics: true }))
      .toEqual({ changed: [] });
    expect(articleChanges(article, {
      ...article, slug: "vpn-setup", title: "VPN setup", summary: "New summary", topicSlug: "remote",
      topicSlugs: ["remote", "it"], body: paragraph("New steps"), bodyText: "New steps",
    }, { slug: true, topics: true })).toEqual({
      changed: ["title", "slug", "summary", "topics", "content"],
      title: { from: "VPN", to: "VPN setup" },
      slug: { from: "vpn", to: "vpn-setup" },
      topics: { from: ["it", "network", "remote"], to: ["remote", "it"] },
    });
    // Without the options, the slug and topics are left to their own events.
    expect(articleChanges(article, { ...article, slug: "other", topicSlug: "remote" })).toEqual({ changed: [] });
    // A body change that leaves the text alone, such as new alt text, still counts.
    expect(articleChanges(article, { ...article, body: { ...paragraph("Steps"), attrs: { x: 1 } } }).changed).toEqual(["content"]);
    // Keywords are short and never shown to readers, so they are copied like the title.
    expect(articleChanges(article, { ...article, keywords: ["GlobalProtect"] })).toEqual({
      changed: ["keywords"], keywords: { from: [], to: ["GlobalProtect"] },
    });
    // Related guides by slug, in order, since readers see them in order.
    expect(articleChanges({ ...article, relatedSlugs: ["duo", "wifi"] }, { ...article, relatedSlugs: ["wifi", "duo"] })).toEqual({
      changed: ["relatedGuides"], relatedGuides: { from: ["duo", "wifi"], to: ["wifi", "duo"] },
    });
    // The audience is one of three short values, copied like the title.
    expect(articleChanges(article, { ...article, audience: "students" })).toEqual({
      changed: ["audience"], audience: { from: "everyone", to: "students" },
    });
  });
});
