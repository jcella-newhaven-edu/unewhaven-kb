import { describe, expect, it } from "vitest";
import { articleAlertStatuses, defaultArticleAlertStatus, isArticleAlertStatus } from "@/lib/article-alert";
import { defaultTopicIcon, isTopicIcon, topicIconOptions, topicIcons } from "@/lib/topic-icons";

describe("topic icons", () => {
  it("includes the default icon", () => {
    expect(isTopicIcon(defaultTopicIcon)).toBe(true);
  });

  it("only accepts catalog names", () => {
    expect(isTopicIcon("wifi")).toBe(true);
    for (const value of ["rocket", "WIFI", "", "toString", "constructor", "__proto__", null, 1]) {
      expect(isTopicIcon(value), String(value)).toBe(false);
    }
  });

  it("lists every icon once with a label", () => {
    expect(topicIconOptions.map(({ id }) => id)).toEqual(Object.keys(topicIcons));
    for (const { id, label } of topicIconOptions) {
      expect(id).toMatch(/^[a-z]+(?:-[a-z0-9]+)*$/);
      expect(label.trim()).not.toBe("");
    }
  });
});

describe("article alert statuses", () => {
  it("includes the default status", () => {
    expect(isArticleAlertStatus(defaultArticleAlertStatus)).toBe(true);
  });

  it("only accepts listed statuses", () => {
    for (const status of Object.keys(articleAlertStatuses)) expect(isArticleAlertStatus(status)).toBe(true);
    for (const value of ["info", "Warning", "", "toString", "hasOwnProperty", undefined, {}]) {
      expect(isArticleAlertStatus(value), String(value)).toBe(false);
    }
  });
});
