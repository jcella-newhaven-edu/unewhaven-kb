"use client";

import type { RelatedGuideOption } from "@/lib/admin/articles";
import { relatedGuidesMax } from "@/lib/admin/validation";
import GuidePicker, { guideStatus, type GuidePickerText } from "../guide-picker";

/** What readers will see of a picked guide, for the editor: only published guides are listed. */
export const relatedGuideStatus = guideStatus;

/**
 * The picked guides' titles, in order, for the publication review and revision history. With none
 * picked, the article page lists guides from the same topic, so say so instead of "Empty".
 */
export function relatedGuideTitles(slugs: string[], titles: ReadonlyMap<string, string>) {
  return slugs.length ? slugs.map((slug) => titles.get(slug) ?? slug).join(" · ") : "None chosen: guides from the same topic";
}

const text: GuidePickerText = {
  legend: "Related guides",
  hint: (count, max) => (
    <>
      Listed after the article, in this order, up to {max} ({count} of {max}).
      With none chosen, the page lists recently updated guides from the same topic.
    </>
  ),
  listLabel: "Chosen related guides",
  addLabel: "Add a related guide",
  noun: "related guides",
  fieldName: "relatedSlugs",
};

/** Up to relatedGuidesMax related guides for the article editor's Article settings. */
export default function RelatedGuidesPicker(props: {
  options: RelatedGuideOption[];
  /** The article being edited, which can't be its own related guide. */
  selfSlug?: string;
  value: string[];
  onChange: (slugs: string[]) => void;
  error?: string;
  disabled?: boolean;
}) {
  return <GuidePicker text={text} max={relatedGuidesMax} {...props} />;
}
