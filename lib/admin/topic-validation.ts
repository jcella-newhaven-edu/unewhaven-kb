// The rules a topic's fields must meet, shared by the Topics form (topic-actions.ts) and content
// imports (content-transfer-format.ts), so an import can't store a topic a save would refuse. Each
// caller keeps its own slug rule and reads its own input: form text or a file's JSON values.

import { hasAnyControlCharacter, hasControlCharacter } from "@/lib/form-fields";

export const topicTitleMax = 160;
/** The longest URL slug the Topics form gives a new topic. */
export const topicSlugMax = 96;
export const topicDescriptionMax = 500;
export const topicTitleMessage = `Enter a single-line title between 1 and ${topicTitleMax} characters.`;
/** As article titles say it. */
export const topicTitleCharactersMessage = "Remove tabs and other special characters from the title.";
export const topicDescriptionMessage = `Use ${topicDescriptionMax} characters or fewer for the description.`;

/**
 * Why a topic title, already trimmed, can't be saved, or null if it can: it must be one line of 1
 * to topicTitleMax characters with no other control characters, tabs included, as article titles.
 */
export function topicTitleError(title: string) {
  if (title.length === 0 || title.length > topicTitleMax || /[\r\n]/.test(title)) return topicTitleMessage;
  return hasAnyControlCharacter(title) ? topicTitleCharactersMessage : null;
}

/** Whether a topic description, already trimmed, is plain text of up to topicDescriptionMax characters. */
export function isTopicDescription(description: string) {
  return description.length <= topicDescriptionMax && !hasControlCharacter(description);
}

/** Whether a sort order fits the topics.sort_order column, a PostgreSQL integer. */
export function isTopicSortOrder(sortOrder: number) {
  return Number.isInteger(sortOrder) && sortOrder >= -2147483648 && sortOrder <= 2147483647;
}
