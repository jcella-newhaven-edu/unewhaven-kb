import type { JSONContent } from "@tiptap/core";
import type { ArticleAudience } from "@/lib/article-audience";

export const transferFormat = "unewhaven-kb";
export const transferVersion = 1;
export const transferMaxMiB = 32;
export const transferMaxBytes = transferMaxMiB * 1024 * 1024;
export const transferMaxRecords = 10_000;

export type TransferMode = "skip" | "update";
export type ExportScope = "all" | "topics" | "topic";

export type TransferTopic = {
  slug: string;
  title: string;
  description: string;
  sortOrder: number;
  parentSlug: string | null;
  icon: string;
};

export type TransferArticle = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  additionalTopicSlugs: string[];
  published: boolean;
  body: JSONContent;
  bodyText?: string;
  // Added after version 1 shipped. An article without it imports with no search keywords.
  keywords?: string[];
  // Added after version 1 shipped: the related guides' slugs, in order. An article without it
  // imports with none. A slug that names no article here, in the file or by an old URL, is left out.
  relatedSlugs?: string[];
  // Added after version 1 shipped: who the article is written for, "everyone", "students" or
  // "faculty_staff". An article without it imports for everyone.
  audience?: ArticleAudience;
};

/** An old article URL that redirects to an article in the same file. */
export type TransferRedirect = {
  oldSlug: string;
  articleSlug: string;
};

export type TransferImage = {
  id: string;
  contentType: string;
  data: string;
};

export type ContentTransfer = {
  format: typeof transferFormat;
  version: typeof transferVersion;
  topics: TransferTopic[];
  articles: TransferArticle[];
  images: TransferImage[];
  // Added after version 1 shipped. Files without it import as before.
  redirects?: TransferRedirect[];
};

type TransferCounts = { created: number; updated: number; skipped: number };

export type TransferSummary = {
  topics: TransferCounts;
  articles: TransferCounts;
  images: { created: number; reused: number };
  redirects: TransferCounts;
  publishedArticles: number;
};

export type TransferResponse = { summary: TransferSummary; token?: string } | { error: string; issues?: string[]; signInRequired?: boolean };
